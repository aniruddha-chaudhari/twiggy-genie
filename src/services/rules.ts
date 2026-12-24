/** The only place that decides whether something may be ordered. Used at search, add, preview and place. */
import { DIETS, SECOND_CONFIRMATION_ABOVE, type Cart, type Diet, type Dish, type Restaurant } from '../contract.js';
import type { carts, users } from '../db/schema.js';
import { AppError, type ErrorCode } from '../lib/errors.js';
import { normaliseAllergens } from './allergens.js';

export type Rules = Cart['rules'];
export type Problem = { code: ErrorCode; message: string };
export type UserRow = typeof users.$inferSelect;
export type CartRow = typeof carts.$inferSelect;

/** DIETS is ordered strictest first, so the lower index wins. */
export const stricterDiet = (a: Diet, b?: Diet | null): Diet =>
  b && DIETS.indexOf(b) < DIETS.indexOf(a) ? b : a;

/** Profile rules plus anything stricter said in chat. Lists are only ever joined, so chat cannot loosen them. */
export function combineRules(
  user: UserRow, cart?: CartRow, extra: { diet?: Diet; exclude_allergens?: string[] } = {},
): Rules {
  const { allergens, unverified } = normaliseAllergens([
    ...user.allergens, ...user.unverifiedAllergens,
    ...(cart?.extraAllergens ?? []), ...(cart?.extraUnverifiedAllergens ?? []),
    ...(extra.exclude_allergens ?? []),
  ]);
  return {
    diet: stricterDiet(stricterDiet(user.diet, cart?.extraDiet), extra.diet),
    allergens,
    unverified_allergens: unverified,
    max_total: cart?.maxTotal ?? null,
    budget: user.budget,
  };
}

function fitsDiet(dish: Dish, diet: Diet) {
  switch (diet) {
    case 'nonveg': return true;
    case 'eggetarian': return dish.veg_type !== 'nonveg';
    case 'veg': return dish.veg_type === 'veg';
    case 'jain': return dish.veg_type === 'veg' && dish.jain_friendly;
  }
}

/** The dataset has no fish label, so fish is found by dish name. */
const contains = (dish: Dish, allergen: string) =>
  allergen === 'fish' ? /\bfish\b/i.test(dish.name) : dish.allergens.includes(allergen);

/** Why this person must not eat this dish. Empty means it is safe. */
export function dishProblems(dish: Dish, rules: Rules): Problem[] {
  const problems: Problem[] = rules.unverified_allergens.map((a) => ({
    code: 'UNVERIFIED_ALLERGEN', message: `We have no allergen data for ${a}, so no dish can be confirmed safe`,
  }));
  const found = rules.allergens.filter((a) => contains(dish, a));
  if (found.length) {
    problems.push({ code: 'ALLERGEN_CONFLICT', message: `${dish.name} contains ${found.join(', ').replaceAll('_', ' ')}` });
  }
  if (!fitsDiet(dish, rules.diet)) {
    const why = dish.veg_type === 'veg' ? 'is not Jain-friendly' : `is ${dish.veg_type}, which does not fit a ${rules.diet} diet`;
    problems.push({ code: 'DIET_CONFLICT', message: `${dish.name} ${why}` });
  }
  return problems;
}

export function restaurantProblems(restaurant: Restaurant, userCity: string): Problem[] {
  const problems: Problem[] = [];
  if (restaurant.city !== userCity) {
    problems.push({ code: 'WRONG_CITY', message: `${restaurant.name} is in ${restaurant.city}, but the delivery address is in ${userCity}` });
  }
  if (!restaurant.is_open) problems.push({ code: 'RESTAURANT_CLOSED', message: `${restaurant.name} is closed` });
  return problems;
}

/** Everything that stops a cart from being ordered. */
export function cartProblems(cart: Cart, userCity: string): Problem[] {
  if (!cart.restaurant) return [{ code: 'EMPTY_CART', message: 'The cart is empty' }];
  return [
    ...cart.items.flatMap((item) => dishProblems(item.dish, cart.rules)),
    ...restaurantProblems(cart.restaurant, userCity),
    ...priceProblems(cart),
  ];
}

export function priceProblems({ total, rules }: Cart): Problem[] {
  if (rules.max_total === null || total <= rules.max_total) return [];
  return [{ code: 'PRICE_LIMIT', message: `The total of ₹${total} is over the ₹${rules.max_total} limit` }];
}

/** A price limit stated in chat replaces the profile budget. */
export function secondConfirmationReasons({ total, rules }: Cart) {
  const reasons: ('ABOVE_2000' | 'OVER_BUDGET')[] = [];
  if (total > SECOND_CONFIRMATION_ABOVE) reasons.push('ABOVE_2000');
  if (rules.max_total === null && rules.budget !== null && total > rules.budget) reasons.push('OVER_BUDGET');
  return reasons;
}

/** Throws the first problem and lists all of them in the details. */
export function rejectIfAny(problems: Problem[]) {
  const [first] = problems;
  if (first) throw new AppError(first.code, first.message, { problems });
}
