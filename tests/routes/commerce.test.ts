import { beforeAll, describe, expect, test } from 'vitest';
import { createApp } from '../../src/create-app.js';
import { testDb } from '../support/db.js';
import { call } from './helpers.js';

let app: ReturnType<typeof createApp>;
beforeAll(async () => {
  app = createApp(await testDb());
}, 60_000);

async function user(profile: object = {}) {
  const res = await call(app, 'POST', '/api/eval/token', { diet: 'veg', city: 'Bengaluru', allergens: ['peanut'], ...profile });
  const bearer = res.json.token as string;
  return {
    get: (path: string) => call(app, 'GET', path, undefined, { bearer }),
    post: (path: string, body?: unknown) => call(app, 'POST', path, body, { bearer }),
  };
}
type User = Awaited<ReturnType<typeof user>>;
const firstDish = async (u: User, query = '') =>
  (await u.get(`/api/restaurants${query}`)).json.restaurants[0].dishes[0];

describe('commerce over REST', () => {
  test('every route needs a token', async () => {
    for (const [method, path] of [['GET', '/api/restaurants'], ['GET', '/api/restaurants/R001/menu'],
      ['POST', '/api/cart/items'], ['POST', '/api/orders/preview'], ['POST', '/api/orders']] as const) {
      expect((await call(app, method, path)).status).toBe(401);
    }
  });

  test('search reads filters from the URL and keeps the profile rules', async () => {
    const u = await user();
    const res = await u.get('/api/restaurants?max_price=200&min_rating=4&max_eta_minutes=60&veg_only=true&limit=3');
    expect(res.status).toBe(200);
    expect(res.json.restaurants.length).toBeGreaterThan(0);
    expect(res.json.restaurants.length).toBeLessThanOrEqual(3);
    for (const r of res.json.restaurants) {
      expect(r).not.toHaveProperty('description');
      expect(r.rating).toBeGreaterThanOrEqual(4);
      for (const d of r.dishes) {
        expect(d.price).toBeLessThanOrEqual(200);
        expect(d.eta_minutes).toBeLessThanOrEqual(60);
        expect(d.veg_type).toBe('veg');
        expect(d.allergens).not.toContain('peanut');
      }
    }
  });

  test('a filter that is not a number or true/false is refused, not ignored', async () => {
    const u = await user();
    expect((await u.get('/api/restaurants?max_price=cheap')).status).toBe(400);
    expect((await u.get('/api/restaurants?veg_only=yes')).status).toBe(400);
  });

  test('exclude_allergens adds to the profile allergies', async () => {
    const u = await user();
    const res = await u.get('/api/restaurants?exclude_allergens=dairy,gluten&limit=20');
    const dishes = res.json.restaurants.flatMap((r: any) => r.dishes);
    expect(dishes.length).toBeGreaterThan(0);
    for (const d of dishes) expect(d.allergens.filter((a: string) => ['dairy', 'gluten', 'peanut'].includes(a))).toEqual([]);
  });

  test('menu, add, preview, place and cancel; an id works once and only for its owner', async () => {
    const u = await user();
    const dish = await firstDish(u);
    const menu = await u.get(`/api/restaurants/${dish.restaurant_id}/menu`);
    expect(menu.json.dishes.find((d: any) => d.id === dish.id).allowed).toBe(true);

    expect((await u.post('/api/cart/items', { dish_id: dish.id })).json.cart.total).toBe(dish.price);
    const id = (await u.post('/api/orders/preview')).json.confirmation_id;

    expect((await u.post('/api/orders', { confirmation_id: 'made-up' })).json.error.code).toBe('INVALID_CONFIRMATION');
    expect((await (await user()).post('/api/orders', { confirmation_id: id })).json.error.code).toBe('INVALID_CONFIRMATION');

    const placed = await u.post('/api/orders', { confirmation_id: id });
    expect(placed.json.status).toBe('placed');
    expect((await u.post('/api/orders', { confirmation_id: id })).json.error.code).toBe('CONFIRMATION_USED');

    const orderId = placed.json.order.id;
    expect((await (await user()).post(`/api/orders/${orderId}/cancel`)).status).toBe(404);
    expect((await u.post(`/api/orders/${orderId}/cancel`)).json.order.status).toBe('CANCELLED');
  });

  test('the guardrails hold: an allergen is refused and over budget asks twice', async () => {
    const u = await user({ budget: 10 });
    const menu = await u.get('/api/restaurants/R001/menu');
    const unsafe = menu.json.dishes.find((d: any) => d.allergens.includes('peanut'))
      ?? menu.json.dishes.find((d: any) => !d.allowed);
    expect((await u.post('/api/cart/items', { dish_id: unsafe.id })).status).toBeGreaterThanOrEqual(400);

    const dish = await firstDish(u);
    await u.post('/api/cart/items', { dish_id: dish.id });
    const id = (await u.post('/api/orders/preview')).json.confirmation_id;
    const first = await u.post('/api/orders', { confirmation_id: id });
    expect(first.json.status).toBe('needs_second_confirmation');
    expect((await u.post('/api/orders', { confirmation_id: first.json.confirmation_id })).json.status).toBe('placed');
  });
});
