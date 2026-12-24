import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import {
  CancelInput, CONFIRMATION_TTL_MS, PlaceInput, STATUS_AT_SECONDS, TrackInput,
  type Cart, type Order, type PlaceOutput, type PreviewOutput,
} from '../contract.js';
import type { Db } from '../db/client.js';
import { carts, confirmations, orderItems, orders, restaurants } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { cancelOpenConfirmations, loadCart, lockUser } from './cart.js';
import { cartProblems, rejectIfAny, secondConfirmationReasons, type UserRow } from './rules.js';

// ---------- confirmation ----------

/** A fingerprint of what the user agreed to: dishes, quantities, prices, rules and address. */
function snapshotHash(cart: Cart, user: UserRow) {
  const agreed = {
    items: cart.items.map((i) => [i.dish.id, i.quantity, i.dish.price]),
    rules: cart.rules,
    address: [user.city, user.address, user.lat, user.lng],
  };
  return createHash('sha256').update(JSON.stringify(agreed)).digest('hex');
}

async function issueConfirmation(tx: Db, user: UserRow, cart: Cart, step: 1 | 2, now: Date) {
  const reasons = secondConfirmationReasons(cart);
  const [row] = await tx.insert(confirmations).values({
    id: `cnf_${randomBytes(16).toString('hex')}`,
    userId: user.id, snapshotHash: snapshotHash(cart, user), step, reasons,
    expiresAt: new Date(now.getTime() + CONFIRMATION_TTL_MS),
  }).returning();
  return { id: row!.id, expiresAt: row!.expiresAt, reasons };
}

export async function previewOrder(db: Db, userId: string, now: () => Date): Promise<z.infer<typeof PreviewOutput>> {
  return db.transaction(async (tx) => {
    const user = await lockUser(tx, userId);
    const cart = await loadCart(tx, user);
    rejectIfAny(cartProblems(cart, user.city));
    const { id, expiresAt, reasons } = await issueConfirmation(tx, user, cart, 1, now());
    return {
      confirmation_id: id, expires_at: expiresAt.toISOString(), cart, address: user.address,
      eta_minutes: cart.eta_minutes!, requires_second_confirmation: reasons.length > 0, reasons,
    };
  });
}

export async function placeOrder(
  db: Db, userId: string, raw: z.input<typeof PlaceInput>, clock: () => Date,
): Promise<z.infer<typeof PlaceOutput>> {
  const input = PlaceInput.parse(raw);
  return db.transaction(async (tx) => {
    const user = await lockUser(tx, userId);
    const now = clock(); // read after the lock, because waiting for it takes time

    const [confirmation] = await tx.select().from(confirmations)
      .where(and(eq(confirmations.id, input.confirmation_id), eq(confirmations.userId, userId)));
    if (!confirmation) throw new AppError('INVALID_CONFIRMATION', 'Unknown confirmation id. Preview the order first.');
    if (confirmation.consumedAt) throw new AppError('CONFIRMATION_USED', 'This confirmation id was already used.');
    if (confirmation.cancelledAt) throw new AppError('CART_CHANGED', 'The cart changed after the preview. Preview it again.');
    if (confirmation.expiresAt <= now) throw new AppError('CONFIRMATION_EXPIRED', 'The confirmation expired. Preview the order again.');

    const cart = await loadCart(tx, user);
    rejectIfAny(cartProblems(cart, user.city));
    if (confirmation.snapshotHash !== snapshotHash(cart, user)) {
      throw new AppError('CART_CHANGED', 'Prices, rules or the address changed after the preview. Preview it again.');
    }

    await tx.update(confirmations).set({ consumedAt: now }).where(eq(confirmations.id, confirmation.id));
    if (confirmation.step === 1 && secondConfirmationReasons(cart).length > 0) {
      const second = await issueConfirmation(tx, user, cart, 2, now);
      return { status: 'needs_second_confirmation', confirmation_id: second.id, reasons: second.reasons };
    }

    const [order] = await tx.insert(orders).values({
      userId, restaurantId: cart.restaurant!.id, confirmationId: confirmation.id, total: cart.total,
      etaMinutes: cart.eta_minutes!, address: user.address, placedAt: now,
    }).returning({ id: orders.id });
    await tx.insert(orderItems).values(cart.items.map((i) => ({
      orderId: order!.id, dishId: i.dish.id, name: i.dish.name, unitPrice: i.dish.price, quantity: i.quantity,
    })));
    await tx.delete(carts).where(eq(carts.userId, userId)); // also deletes its items and chat rules
    await cancelOpenConfirmations(tx, userId, now);
    return { status: 'placed', order: await findOrder(tx, userId, order!.id, now) };
  });
}

// ---------- status ----------

/** Status depends only on time since placement, so nothing has to run in the background. */
export function orderProgress(placedAt: Date, cancelledAt: Date | null, now: Date) {
  const until = cancelledAt ?? now;
  const timeline: Order['timeline'] = (Object.keys(STATUS_AT_SECONDS) as (keyof typeof STATUS_AT_SECONDS)[])
    .map((status) => ({ status, at: new Date(placedAt.getTime() + STATUS_AT_SECONDS[status] * 1000) }))
    .filter((step) => step.status === 'PLACED' || step.at <= until)
    .map((step) => ({ status: step.status, at: step.at.toISOString() }));
  if (cancelledAt) timeline.push({ status: 'CANCELLED', at: cancelledAt.toISOString() });
  const status = timeline.at(-1)!.status;
  return { status, timeline, can_cancel: status === 'PLACED' || status === 'ACCEPTED' };
}

// ---------- reading and cancelling ----------

/** Newest first. Always filtered by user, so nobody can read another person's order. */
async function loadOrders(db: Db, userId: string, now: Date, options: { id?: string; limit: number }): Promise<Order[]> {
  const rows = await db.select({ order: orders, restaurantName: restaurants.name }).from(orders)
    .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
    .where(and(eq(orders.userId, userId), options.id ? eq(orders.id, options.id) : undefined))
    .orderBy(desc(orders.placedAt)).limit(options.limit);
  if (!rows.length) return [];
  const items = await db.select().from(orderItems)
    .where(inArray(orderItems.orderId, rows.map((r) => r.order.id))).orderBy(orderItems.dishId);

  return rows.map(({ order, restaurantName }) => ({
    id: order.id,
    restaurant: { id: order.restaurantId, name: restaurantName },
    items: items.filter((i) => i.orderId === order.id)
      .map((i) => ({ dish_id: i.dishId, name: i.name, unit_price: i.unitPrice, quantity: i.quantity })),
    total: order.total,
    address: order.address,
    eta_minutes: order.etaMinutes,
    placed_at: order.placedAt.toISOString(),
    ...orderProgress(order.placedAt, order.cancelledAt, now),
  }));
}

/** Without an id this is the latest order. */
async function findOrder(db: Db, userId: string, id: string | undefined, now: Date): Promise<Order> {
  // Postgres raises an error on a malformed uuid, so check it first.
  const valid = id === undefined || z.uuid().safeParse(id).success;
  const [order] = valid ? await loadOrders(db, userId, now, { id, limit: 1 }) : [];
  if (!order) throw new AppError('NOT_FOUND', id === undefined ? 'You have no orders yet' : 'Order not found');
  return order;
}

export async function trackOrder(db: Db, userId: string, raw: z.input<typeof TrackInput>, now: () => Date) {
  const input = TrackInput.parse(raw);
  return { order: await findOrder(db, userId, input.order_id, now()) };
}

export async function cancelOrder(db: Db, userId: string, raw: z.input<typeof CancelInput>, clock: () => Date) {
  const input = CancelInput.parse(raw);
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const now = clock();
    const order = await findOrder(tx, userId, input.order_id, now);
    if (!order.can_cancel) {
      throw new AppError('NOT_CANCELLABLE', `This order is ${order.status} and can no longer be cancelled`, { status: order.status });
    }
    await tx.update(orders).set({ cancelledAt: now }).where(eq(orders.id, order.id));
    return { order: await findOrder(tx, userId, order.id, now) };
  });
}

export const listOrders = (db: Db, userId: string, limit: number, now: () => Date) =>
  loadOrders(db, userId, now(), { limit });
