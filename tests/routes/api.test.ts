import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, test } from 'vitest';
import { rateLimit } from '../../src/auth/rate-limit.js';
import { createApp } from '../../src/create-app.js';
import type { Db } from '../../src/db/client.js';
import { rateLimits, tokens, users } from '../../src/db/schema.js';
import { orderRoutes } from '../../src/routes/orders.js';
import { testDb } from '../support/db.js';
import { call, emptyCart, fakeCommerce, order } from './helpers.js';

let db: Db;
let app: ReturnType<typeof createApp>;
const fake = fakeCommerce();
beforeAll(async () => {
  db = await testDb();
  app = createApp(db, fake.service);
}, 60_000);

let n = 0;
const newUser = () => ({
  email: `user${++n}@example.com`, password: 'correct horse', name: 'Asha', diet: 'veg', city: 'Pune', address: '1 MG Road, Pune',
});
async function signup() {
  const body = newUser();
  const res = await call(app, 'POST', '/api/auth/signup', body);
  expect(res.status).toBe(201);
  return { ...body, cookie: res.cookie, id: res.json.profile.id as string };
}
const mcpToken = async (cookie: string) => (await call(app, 'POST', '/api/tokens', { label: 'Cursor' }, { cookie })).json;
const evalToken = (body: unknown) => call(app, 'POST', '/api/eval/token', body);
const me = async (bearer: string) => (await call(app, 'GET', '/api/me', undefined, { bearer })).json.profile;

describe('accounts', () => {
  test('signup stores a scrypt hash, sets a safe cookie and never returns the hash', async () => {
    const body = { ...newUser(), allergens: ['Milk', 'kiwi'], budget: 500 };
    const res = await call(app, 'POST', '/api/auth/signup', body);
    expect(res.json.profile).toMatchObject({ diet: 'veg', allergens: ['dairy'], unverified_allergens: ['kiwi'], budget: 500, city: 'Pune' });
    expect(res.json.profile.lat).toBeCloseTo(18.5, 0);
    expect(res.setCookie).toMatch(/^twiggy_session=twg_.*HttpOnly.*SameSite=Lax/);
    const [row] = await db.select().from(users).where(eq(users.id, res.json.profile.id));
    expect(row!.passwordHash).toMatch(/^[0-9a-f]{32}:[0-9a-f]{64}$/);
    expect(JSON.stringify(res.json)).not.toContain(row!.passwordHash);
    expect((await call(app, 'POST', '/api/auth/signup', { ...body, email: body.email.toUpperCase() })).json.error.code).toBe('CONFLICT');
  });

  test('signup needs only name, email and password', async () => {
    const { email, password, name } = newUser();
    const res = await call(app, 'POST', '/api/auth/signup', { email, password, name });
    expect(res.json.profile).toMatchObject({ diet: 'veg', city: 'Bengaluru', address: 'Address not set, Bengaluru', allergens: [] });
  });

  test('login works, and its errors do not reveal whether the email exists', async () => {
    const user = await signup();
    const ok = await call(app, 'POST', '/api/auth/login', { email: ` ${user.email.toUpperCase()} `, password: user.password });
    expect([ok.status, ok.json.profile.id]).toEqual([200, user.id]);
    const wrong = await call(app, 'POST', '/api/auth/login', { email: user.email, password: 'nope' });
    const missing = await call(app, 'POST', '/api/auth/login', { email: 'nobody@example.com', password: 'nope' });
    expect(wrong.status).toBe(401);
    expect([missing.status, missing.json]).toEqual([wrong.status, wrong.json]);
  });

  test('logout kills the session on the server, not only in the browser', async () => {
    const { cookie } = await signup();
    expect((await call(app, 'POST', '/api/auth/logout', undefined, { cookie })).status).toBe(200);
    expect((await call(app, 'GET', '/api/me', undefined, { cookie })).status).toBe(401);
    expect((await call(app, 'POST', '/api/auth/logout')).status).toBe(200);
  });

  test('demo makes a separate temporary user each time', async () => {
    const [a, b] = [await call(app, 'POST', '/api/auth/demo'), await call(app, 'POST', '/api/auth/demo')];
    expect(a.json.profile.kind).toBe('demo');
    expect(a.json.profile.id).not.toBe(b.json.profile.id);
    expect((await call(app, 'GET', '/api/me', undefined, { cookie: a.cookie })).json.profile.id).toBe(a.json.profile.id);
  });

  test('profile edits: allergens are normalised, a new city needs an address, and other fields are ignored', async () => {
    const { cookie, email } = await signup();
    const patch = (body: unknown) => call(app, 'PATCH', '/api/me', body, { cookie });
    expect((await patch({ allergens: ['prawns', 'mustard'], budget: 300 })).json.profile)
      .toMatchObject({ allergens: ['shellfish'], unverified_allergens: ['mustard'], budget: 300, city: 'Pune' });
    expect((await patch({ budget: null })).json.profile).toMatchObject({ budget: null, allergens: ['shellfish'] });
    expect((await patch({ city: 'Mumbai' })).status).toBe(400);
    const moved = (await patch({ city: 'Mumbai', address: '2 Hill Road, Mumbai', kind: 'eval', email: 'x@y.com' })).json.profile;
    expect(moved).toMatchObject({ city: 'Mumbai', kind: 'registered', email });
    expect(moved.lat).toBeCloseTo(19.1, 0);
    expect((await patch({})).status).toBe(400);
    expect((await patch('{not json')).json.error.code).toBe('VALIDATION');
  });
});

describe('tokens', () => {
  test('an MCP token can read but cannot edit the profile or manage tokens', async () => {
    const { cookie, id } = await signup();
    const { token, id: tokenId } = await mcpToken(cookie);
    const evalOne = (await evalToken({ diet: 'jain', city: 'Delhi' })).json.token;
    expect((await me(token)).id).toBe(id);
    for (const bearer of [token, evalOne]) {
      for (const [method, path, body] of [
        ['PATCH', '/api/me', { diet: 'nonveg' }], ['GET', '/api/tokens', undefined],
        ['POST', '/api/tokens', {}], ['DELETE', `/api/tokens/${tokenId}`, undefined],
      ] as const) {
        const res = await call(app, method, path, body, { bearer });
        expect([res.status, res.json.error.code], `${method} ${path}`).toEqual([403, 'FORBIDDEN']);
      }
    }
    expect((await me(token)).diet).toBe('veg');
  });

  test('a token is shown once, and revoked, expired or bad tokens fail', async () => {
    const { cookie } = await signup();
    const { token, id } = await mcpToken(cookie);
    const list = await call(app, 'GET', '/api/tokens', undefined, { cookie });
    expect(list.json.tokens).toMatchObject([{ id, label: 'Cursor' }]);
    expect(JSON.stringify(list.json)).not.toContain('twg_');

    const status = async (bearer: string) => (await call(app, 'GET', '/api/cart', undefined, { bearer })).status;
    expect(await status(token)).toBe(200);
    expect((await call(app, 'DELETE', `/api/tokens/${id}`, undefined, { cookie })).status).toBe(200);
    expect(await status(token)).toBe(401);
    expect((await call(app, 'DELETE', `/api/tokens/${id}`, undefined, { cookie })).status).toBe(404);

    const second = await mcpToken(cookie);
    await db.update(tokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(tokens.id, second.id));
    expect(await status(second.token)).toBe(401);
    // A bad header is refused, even next to a good cookie.
    expect((await call(app, 'GET', '/api/me', undefined, { cookie, bearer: 'twg_wrong' })).status).toBe(401);
  });
});

test('user A cannot see or change the cart, orders or tokens of user B', async () => {
  const [a, b] = [await signup(), await signup()];
  const secret = order();
  fake.orders.set(b.id, [secret]);
  fake.carts.set(b.id, { ...emptyCart, total: 999 });
  const bToken = await mcpToken(b.cookie);
  const get = async (path: string, cookie: string) => call(app, 'GET', path, undefined, { cookie });

  expect((await get(`/api/orders/${secret.id}`, b.cookie)).json.order.id).toBe(secret.id);
  expect((await get(`/api/orders/${secret.id}`, a.cookie)).status).toBe(404);
  expect((await get(`/api/orders/${secret.id}/events`, a.cookie)).status).toBe(404);
  expect((await get('/api/orders', a.cookie)).json).toEqual({ orders: [] });
  expect((await get(`/api/orders?user_id=${b.id}`, a.cookie)).json).toEqual({ orders: [] });
  expect((await get('/api/cart', b.cookie)).json.cart.total).toBe(999);
  expect((await get('/api/cart', a.cookie)).json.cart.total).toBe(0);
  expect((await get('/api/tokens', a.cookie)).json.tokens).toEqual([]);
  expect((await call(app, 'DELETE', `/api/tokens/${bToken.id}`, undefined, { cookie: a.cookie })).status).toBe(404);
  expect((await me(bToken.token)).id).toBe(b.id);
  for (const path of ['/api/me', '/api/cart', '/api/orders', '/api/tokens', `/api/orders/${secret.id}/events`]) {
    expect((await call(app, 'GET', path)).status, path).toBe(401);
  }
  expect((await get('/api/orders/not-a-uuid', a.cookie)).status).toBe(404);
});

describe('eval token', () => {
  test('accepts all four diets in any case, with no allergens or budget, and always makes a new user', async () => {
    const ids = new Set<string>();
    for (const [sent, diet] of [['jain', 'jain'], ['VEG', 'veg'], ['Eggetarian', 'eggetarian'], ['Non-Veg', 'nonveg'], ['jain', 'jain']]) {
      const res = await evalToken({ diet: sent, city: 'bengaluru' });
      expect([res.status, Object.keys(res.json)]).toEqual([200, ['token']]);
      const user = await me(res.json.token);
      expect(user).toMatchObject({ kind: 'eval', diet, city: 'Bengaluru', allergens: [], unverified_allergens: [], budget: null });
      expect(user.address).toContain('Bengaluru');
      ids.add(user.id);
    }
    expect(ids.size).toBe(5);
    const [row] = await db.select().from(tokens).where(eq(tokens.kind, 'eval')).limit(1);
    expect((row!.expiresAt.getTime() - Date.now()) / 86_400_000).toBeCloseTo(30, 1);
  });

  test('stores odd allergens as unverified and copes with loose values', async () => {
    const profile = async (extra: object) => me((await evalToken({ diet: 'veg', city: 'Delhi', ...extra })).json.token);
    expect(await profile({ allergens: ['PEANUT', 'Tree Nuts', 'Sesame', 'fish'], budget: 500 }))
      .toMatchObject({ allergens: ['fish', 'peanut', 'tree_nut'], unverified_allergens: ['sesame'], budget: 500 });
    expect(await profile({ allergens: 'dairy, egg', budget: '450.9' })).toMatchObject({ allergens: ['dairy', 'egg'], budget: 450 });
    expect(await profile({ allergens: null, budget: null })).toMatchObject({ allergens: [], budget: null });
    expect(await profile({ allergens: ['none'], budget: 0 })).toMatchObject({ unverified_allergens: [], budget: 0 });
  });

  test('refuses a diet, city or budget it cannot honour', async () => {
    for (const bad of [{ city: 'Delhi' }, { diet: 'keto', city: 'Delhi' }, { diet: 'veg', city: 'Paris' }, { diet: 'veg', city: 'Delhi', budget: 'lots' }, { diet: 'veg', city: 'Delhi', budget: -1 }]) {
      expect((await evalToken(bad)).status, JSON.stringify(bad)).toBe(400);
    }
  });
});

describe('rate limits', () => {
  test('parallel hits are all counted, and a new window starts fresh', async () => {
    const hit = () => rateLimit(db, 'test', 3, 15);
    const results = await Promise.allSettled([hit(), hit(), hit(), hit(), hit()]);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(2);
    await db.update(rateLimits).set({ windowStart: new Date(Date.now() - 16 * 60_000) }).where(eq(rateLimits.key, 'test'));
    await hit();
    expect((await db.select().from(rateLimits).where(eq(rateLimits.key, 'test')))[0]!.count).toBe(1);
  });

  test('login is blocked after 20 tries on one account, even with the right password', async () => {
    const user = await signup();
    await db.insert(rateLimits).values({ key: `login:email:${user.email}`, count: 20, windowStart: new Date() });
    const res = await call(app, 'POST', '/api/auth/login', { email: user.email, password: user.password });
    expect([res.status, res.json.error.code]).toEqual([429, 'RATE_LIMITED']);
  });
});

describe('order events', () => {
  const quick = (maxMs: number) => orderRoutes({ db, commerce: fake.service }, { pollMs: 10, maxMs });
  const statuses = (text: string) => [...text.matchAll(/^id: (\w+)$/gm)].map((m) => m[1]);

  test('sends each status once, ends when delivered, and tells a reconnecting browser to stop', async () => {
    const { id, cookie } = await signup();
    const live = order();
    fake.orders.set(id, [live]);
    const url = `/orders/${live.id}/events`;
    const res = await quick(5000).request(url, { headers: { cookie } });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    setTimeout(() => { live.status = 'ACCEPTED'; }, 60);
    setTimeout(() => { live.status = 'DELIVERED'; }, 120);
    const text = await res.text();
    expect(statuses(text)).toEqual(['PLACED', 'ACCEPTED', 'DELIVERED']);
    expect(text).toContain('event: order\n');
    expect(JSON.parse(text.match(/^data: (.*)$/m)![1]!).id).toBe(live.id);
    expect((await quick(5000).request(url, { headers: { cookie, 'last-event-id': 'DELIVERED' } })).status).toBe(204);
  });

  test('closes itself at the time limit while the order is still open', async () => {
    const { id, cookie } = await signup();
    const live = order();
    fake.orders.set(id, [live]);
    const res = await quick(50).request(`/orders/${live.id}/events`, { headers: { cookie } });
    expect(statuses(await res.text())).toEqual(['PLACED']);
  });
});
