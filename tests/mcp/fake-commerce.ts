import { asc, eq } from 'drizzle-orm';
import type { Cart, CommerceService, Order, Restaurant } from '../../src/contract.js';
import type { Db } from '../../src/db/client.js';
import { dishes, restaurants, users } from '../../src/db/schema.js';
import { AppError } from '../../src/lib/errors.js';

const CONFIRMATION = 'conf_from_preview';

/**
 * A small stand-in for the T1 service, reading real rows. It has no business rules.
 * On purpose, it leaks the restaurant description, so the tests prove that the MCP layer removes it.
 */
export function fakeCommerce(db: Db) {
  const calls: { method: string; userId: string }[] = [];
  const log = (method: string, userId: string) => calls.push({ method, userId });

  const toRestaurant = (r: typeof restaurants.$inferSelect) => ({
    id: r.id, name: r.name, city: r.city as Restaurant['city'], cuisine: r.cuisine, rating: r.rating,
    price_band: r.priceBand, is_open: r.isOpen, open_hours: r.openHours, distance_km: 1.5, description: r.description,
  });
  const toDish = (d: typeof dishes.$inferSelect) => ({
    id: d.id, restaurant_id: d.restaurantId, name: d.name, veg_type: d.vegType, jain_friendly: d.jainFriendly,
    spice_level: d.spiceLevel, allergens: d.allergens, price: d.price, prep_minutes: d.prepMinutes, rating: d.rating,
  });
  const menu = async (restaurantId: string) =>
    (await db.select().from(dishes).where(eq(dishes.restaurantId, restaurantId)).orderBy(asc(dishes.id))).map(toDish);

  const carts = new Map<string, Cart>();
  const cartOf = (userId: string): Cart => carts.get(userId) ?? {
    restaurant: null, items: [], total: 0, eta_minutes: null,
    rules: { diet: 'nonveg', allergens: [], unverified_allergens: [], max_total: null, budget: null },
  };
  const order: Order = {
    id: 'order_1', restaurant: { id: 'R001', name: 'Test' }, items: [], total: 0, address: '1 Test Street',
    eta_minutes: 30, status: 'PLACED', placed_at: new Date().toISOString(), timeline: [], can_cancel: true,
  };

  const service: CommerceService = {
    async searchRestaurants(userId) {
      log('searchRestaurants', userId);
      const [user] = await db.select().from(users).where(eq(users.id, userId));
      const rows = await db.select().from(restaurants).where(eq(restaurants.city, user!.city));
      const found = rows.map((r) => ({ ...toRestaurant(r), eta_minutes: 30, dishes: [] }));
      return { restaurants: found, hidden: { count: 0, reasons: [] } };
    },
    async getMenu(userId, { restaurant_id }) {
      log('getMenu', userId);
      const [r] = await db.select().from(restaurants).where(eq(restaurants.id, restaurant_id));
      if (!r) throw new AppError('NOT_FOUND', 'No such restaurant', { restaurant_id });
      const list = (await menu(r.id)).map((d) => ({ ...d, allowed: true, blocked_reasons: [] }));
      return { restaurant: toRestaurant(r), dishes: list };
    },
    async addToCart(userId, { dish_id, quantity = 1 }) {
      log('addToCart', userId);
      const [row] = await db.select().from(dishes).where(eq(dishes.id, dish_id));
      if (!row) throw new AppError('NOT_FOUND', 'No such dish', { dish_id });
      const [r] = await db.select().from(restaurants).where(eq(restaurants.id, row.restaurantId));
      const line = { dish: toDish(row), quantity, line_total: row.price * quantity };
      const cart = { ...cartOf(userId), restaurant: toRestaurant(r!), items: [line], total: line.line_total, eta_minutes: 30 };
      carts.set(userId, cart);
      return { cart };
    },
    async viewCart(userId) {
      log('viewCart', userId);
      return { cart: cartOf(userId) };
    },
    async previewOrder(userId) {
      log('previewOrder', userId);
      return {
        confirmation_id: CONFIRMATION, expires_at: new Date().toISOString(), cart: cartOf(userId),
        address: '1 Test Street', eta_minutes: 30, requires_second_confirmation: false, reasons: [],
      };
    },
    async placeOrder(userId, { confirmation_id }) {
      log('placeOrder', userId);
      if (confirmation_id !== CONFIRMATION) throw new AppError('INVALID_CONFIRMATION', 'Unknown confirmation id');
      return { status: 'placed', order };
    },
    async trackOrder(userId) {
      log('trackOrder', userId);
      return { order };
    },
    async cancelOrder(userId) {
      log('cancelOrder', userId);
      return { order: { ...order, status: 'CANCELLED', can_cancel: false } };
    },
    async listOrders() { return [order]; },
  };
  return { service, calls };
}
