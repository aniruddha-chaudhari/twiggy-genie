import type { Hono } from 'hono';
import type { Cart, CommerceService, Order } from '../../src/contract.js';
import { AppError } from '../../src/lib/errors.js';

export const order = (over: Partial<Order> = {}): Order => ({
  id: crypto.randomUUID(), restaurant: { id: 'R001', name: 'Chaat Hub 1' },
  items: [{ dish_id: 'D0001', name: 'Mysore Masala Dosa', unit_price: 343, quantity: 1 }],
  total: 343, address: '1 Test Street', eta_minutes: 30, status: 'PLACED',
  placed_at: new Date().toISOString(), timeline: [], can_cancel: true, ...over,
});

/** Stands in for T1. It stores data per user, so a route that passes the wrong user id fails the tests. */
export function fakeCommerce() {
  const orders = new Map<string, Order[]>();
  const carts = new Map<string, Cart>();
  const service = {
    viewCart: async (userId) => ({ cart: carts.get(userId) ?? emptyCart }),
    listOrders: async (userId) => orders.get(userId) ?? [],
    trackOrder: async (userId, { order_id }) => {
      const found = orders.get(userId)?.find((o) => o.id === order_id);
      if (!found) throw new AppError('NOT_FOUND', 'Order not found');
      return { order: { ...found } };
    },
  } satisfies Partial<CommerceService>;
  return { orders, carts, service: service as unknown as CommerceService };
}

export const emptyCart: Cart = {
  restaurant: null, items: [], total: 0, eta_minutes: null,
  rules: { diet: 'veg', allergens: [], unverified_allergens: [], max_total: null, budget: null },
};

export type Auth = { cookie?: string; bearer?: string; headers?: Record<string, string> };

export async function call(app: Hono, method: string, path: string, body?: unknown, auth: Auth = {}) {
  const res = await app.request(path, {
    method,
    headers: {
      ...(body !== undefined && { 'content-type': 'application/json' }),
      ...(auth.cookie && { cookie: auth.cookie }),
      ...(auth.bearer && { authorization: `Bearer ${auth.bearer}` }),
      ...auth.headers,
    },
    ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
  const setCookie = res.headers.get('set-cookie') ?? '';
  return { status: res.status, json: await res.json() as any, setCookie, cookie: setCookie.split(';')[0]! };
}
