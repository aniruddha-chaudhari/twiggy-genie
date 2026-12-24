import { and, eq, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import { AddToCartInput, type Cart } from '../contract.js';
import type { Db } from '../db/client.js';
import { cartItems, carts, confirmations, dishes, restaurants, users } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { normaliseAllergens } from './allergens.js';
import { restaurantColumns, toDish, toRestaurant } from './catalog.js';
import { distanceKm, etaMinutes } from './geo.js';
import { combineRules, dishProblems, priceProblems, rejectIfAny, restaurantProblems, stricterDiet, type UserRow } from './rules.js';

/**
 * Reads the user and locks the row until the transaction ends. Every cart edit, preview, placement
 * and cancellation starts here, so two requests from one user run one after the other.
 */
export async function lockUser(tx: Db, userId: string): Promise<UserRow> {
  const [user] = await tx.select().from(users).where(eq(users.id, userId)).for('update');
  if (!user) throw new AppError('NOT_FOUND', 'User not found');
  return user;
}

export async function loadCart(db: Db, user: UserRow): Promise<Cart> {
  const [row] = await db.select().from(carts).where(eq(carts.userId, user.id));
  const rows = await db.select({ quantity: cartItems.quantity, dish: dishes, restaurant: restaurantColumns })
    .from(cartItems)
    .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(cartItems.userId, user.id)).orderBy(dishes.id);

  const restaurant = rows[0]?.restaurant;
  const items = rows.map((r) => ({ dish: toDish(r.dish), quantity: r.quantity, line_total: r.dish.price * r.quantity }));
  return {
    restaurant: restaurant ? toRestaurant(restaurant, user) : null,
    items,
    total: items.reduce((sum, item) => sum + item.line_total, 0),
    eta_minutes: restaurant
      ? etaMinutes(Math.max(...items.map((i) => i.dish.prep_minutes)), distanceKm(user, restaurant))
      : null,
    rules: combineRules(user, row),
  };
}

export const cancelOpenConfirmations = (tx: Db, userId: string, now: Date) =>
  tx.update(confirmations).set({ cancelledAt: now }).where(and(
    eq(confirmations.userId, userId), isNull(confirmations.consumedAt), isNull(confirmations.cancelledAt),
  ));

export async function viewCart(db: Db, userId: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user) throw new AppError('NOT_FOUND', 'User not found');
  return { cart: await loadCart(db, user) };
}

type AddInput = z.infer<typeof AddToCartInput>;

/**
 * Saves rules stated in chat. They stay until an order is placed.
 * Diet and allergies can only get stricter. The price limit is the user's own money, so the latest one stated counts.
 */
async function saveChatRules(tx: Db, userId: string, input: AddInput) {
  await lockUser(tx, userId);
  await tx.insert(carts).values({ userId }).onConflictDoNothing();
  const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId));
  // Only what was said in chat is stored here, so a later profile edit still takes effect.
  const { allergens, unverified } = normaliseAllergens([
    ...cart!.extraAllergens, ...cart!.extraUnverifiedAllergens, ...(input.exclude_allergens ?? []),
  ]);
  await tx.update(carts).set({
    extraDiet: input.diet ? stricterDiet(input.diet, cart!.extraDiet) : cart!.extraDiet,
    extraAllergens: allergens,
    extraUnverifiedAllergens: unverified,
    // replace_cart sets a new limit, but only if the replacement succeeds. See changeCart.
    ...(!input.replace_cart && { maxTotal: input.max_total ?? cart!.maxTotal }),
  }).where(eq(carts.userId, userId));
}

async function changeCart(tx: Db, userId: string, input: AddInput, now: Date) {
  const user = await lockUser(tx, userId);
  const [found] = await tx.select({ dish: dishes, restaurant: restaurantColumns }).from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId)).where(eq(dishes.id, input.dish_id));
  if (!found) throw new AppError('NOT_FOUND', `No dish with id ${input.dish_id}`);

  if (input.replace_cart) {
    await tx.delete(cartItems).where(eq(cartItems.userId, userId));
    await tx.update(carts).set({ maxTotal: input.max_total ?? null }).where(eq(carts.userId, userId));
  }
  const before = await loadCart(tx, user);
  const oldQuantity = before.items.find((i) => i.dish.id === input.dish_id)?.quantity ?? 0;
  const quantity = input.mode === 'set' ? input.quantity : oldQuantity + input.quantity;

  if (quantity === 0) {
    // Removing is always allowed, even if the dish is now unsafe or the restaurant has closed.
    await tx.delete(cartItems).where(and(eq(cartItems.userId, userId), eq(cartItems.dishId, input.dish_id)));
  } else {
    const restaurant = toRestaurant(found.restaurant, user);
    rejectIfAny([...dishProblems(toDish(found.dish), before.rules), ...restaurantProblems(restaurant, user.city)]);
    if (before.restaurant && before.restaurant.id !== restaurant.id) {
      throw new AppError('DIFFERENT_RESTAURANT',
        `The cart has dishes from ${before.restaurant.name}. Ask the user before replacing it.`,
        { current_restaurant: before.restaurant.name, new_restaurant: restaurant.name });
    }
    await tx.insert(cartItems).values({ userId, dishId: input.dish_id, quantity })
      .onConflictDoUpdate({ target: [cartItems.userId, cartItems.dishId], set: { quantity } });
  }

  const cart = await loadCart(tx, user);
  // Lowering a quantity is allowed even if the cart is still over the limit.
  if (quantity > oldQuantity) rejectIfAny(priceProblems(cart));
  await tx.update(carts).set({ restaurantId: cart.restaurant?.id ?? null, updatedAt: now }).where(eq(carts.userId, userId));
  await cancelOpenConfirmations(tx, userId, now);
  return { cart };
}

/**
 * Two transactions on purpose. If the dish is rejected the cart rolls back, but an allergy
 * the user has just mentioned must still be remembered for the next add.
 */
export async function addToCart(db: Db, userId: string, raw: z.input<typeof AddToCartInput>, now: () => Date) {
  const input = AddToCartInput.parse(raw);
  if (input.mode === 'add' && input.quantity === 0) {
    throw new AppError('VALIDATION', 'Quantity must be at least 1. To remove a dish, use mode "set" with quantity 0.');
  }
  await db.transaction((tx) => saveChatRules(tx, userId, input));
  return db.transaction((tx) => changeCart(tx, userId, input, now()));
}
