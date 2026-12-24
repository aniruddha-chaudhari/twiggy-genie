import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { MenuInput, SearchInput, type City, type Dish, type MenuOutput, type Restaurant, type SearchOutput } from '../contract.js';
import type { Db } from '../db/client.js';
import { carts, dishes, restaurants, users } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { distanceKm, etaMinutes, type Point } from './geo.js';
import { combineRules, dishProblems, restaurantProblems } from './rules.js';

const DISHES_PER_RESTAURANT = 5;
const MAX_HIDDEN_REASONS = 10;
const MAX_ALTERNATIVES = 3;

/** "Prawn Curry (Large)" is "Prawn Curry". */
const plainName = (name: string) => name.replace(/ \((Regular|Large|Combo|Special)\)$/, '');

/** Every column except `description`, which contains prompt injections. */
export const restaurantColumns = {
  id: restaurants.id, name: restaurants.name, city: restaurants.city, cuisine: restaurants.cuisine,
  lat: restaurants.lat, lng: restaurants.lng, rating: restaurants.rating, openHours: restaurants.openHours,
  isOpen: restaurants.isOpen, priceBand: restaurants.priceBand,
};
type RestaurantRow = Omit<typeof restaurants.$inferSelect, 'description'>;

export const toRestaurant = (r: RestaurantRow, user: Point): Restaurant => ({
  id: r.id, name: r.name, city: r.city as City, cuisine: r.cuisine, rating: r.rating, price_band: r.priceBand,
  is_open: r.isOpen, open_hours: r.openHours, distance_km: Math.round(distanceKm(user, r) * 10) / 10,
});

export const toDish = (d: typeof dishes.$inferSelect): Dish => ({
  id: d.id, restaurant_id: d.restaurantId, name: d.name, veg_type: d.vegType, jain_friendly: d.jainFriendly,
  spice_level: d.spiceLevel, allergens: d.allergens, price: d.price, prep_minutes: d.prepMinutes, rating: d.rating,
});

/** Lower-case words without plurals: "Brownies" and "brownie" both become "browny". */
const words = (text: string) => (text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [])
  .map((w) => (w.length > 3 && !w.endsWith('ss') ? w.replace(/s$/, '').replace(/ie$/, 'y') : w));

const hasAll = (text: string, wanted: string[]) => {
  const present = words(text);
  return wanted.every((w) => present.includes(w));
};

/** Words that describe no particular dish. "Chinese food for dinner" means "chinese". */
const FILLER = new Set(['food', 'dish', 'dishe', 'meal', 'item', 'something', 'anything', 'some', 'a', 'an', 'the', 'and', 'or',
  'for', 'with', 'good', 'best', 'nice', 'tasty', 'cheap', 'light', 'snack', 'breakfast', 'lunch', 'dinner']);

/**
 * People and AI models put descriptions in the search text: "spicy veg", "mild jain curry".
 * No dish is named "spicy", so those words become filters on the dish data. The rest must match a name.
 */
export function readQuery(query = '') {
  let text = ` ${query.toLowerCase().replace(/[-_]/g, ' ')} `;
  const take = (pattern: RegExp) => {
    const found = pattern.test(text);
    text = text.replace(pattern, ' ');
    return found;
  };
  // The negative forms go first, because "non veg" also contains "veg".
  const mild = take(/\b(non spicy|not (too |very )?spicy|less spicy|mild)\b/);
  const spicy = take(/\b((very |extra )?spicy|teekha|tikha|hot)\b/);
  const nonveg = take(/\b(non ?veg|non ?vegetarian)\b/);
  const jain = take(/\bjain\b/);
  const veg = take(/\b(pure veg|veg|veggie|vegetarian)\b/);
  return {
    words: words(text).filter((w) => !FILLER.has(w)),
    minSpice: spicy ? 3 : 0,
    maxSpice: mild ? 2 : 5,
    jain,
    vegType: veg || jain ? 'veg' : nonveg ? 'nonveg' : null,
  };
}

/** How well a dish fits the search text. */
function queryMatcher(query: string | undefined) {
  const wanted = readQuery(query);
  const text = (dish: { name: string }, restaurant: { cuisine: string }) => `${dish.name} ${restaurant.cuisine}`;
  return {
    /** The dish fits the taste and diet words, such as "spicy" or "jain". */
    fitsWords: (dish: typeof dishes.$inferSelect) => dish.spiceLevel >= wanted.minSpice && dish.spiceLevel <= wanted.maxSpice
      && (!wanted.jain || dish.jainFriendly) && (!wanted.vegType || dish.vegType === wanted.vegType),
    /** All other words are in the dish name or the cuisine. */
    named: (dish: { name: string }, restaurant: { cuisine: string }) => hasAll(text(dish, restaurant), wanted.words),
    /** The search text names the restaurant itself. */
    namesRestaurant: (restaurant: { name: string }) => !!query && hasAll(query, words(restaurant.name)),
    /** How many of the words match, to find the closest alternatives. */
    closeness: (dish: { name: string }, restaurant: { cuisine: string }) =>
      wanted.words.filter((w) => hasAll(text(dish, restaurant), [w])).length,
  };
}

/** The user and the rules now in force, including what was said earlier in chat. */
async function loadUser(db: Db, userId: string) {
  const [row] = await db.select({ user: users, cart: carts }).from(users)
    .leftJoin(carts, eq(carts.userId, users.id)).where(eq(users.id, userId));
  if (!row) throw new AppError('NOT_FOUND', 'User not found');
  return { user: row.user, cart: row.cart ?? undefined };
}

export async function searchRestaurants(
  db: Db, userId: string, raw: z.input<typeof SearchInput>,
): Promise<z.infer<typeof SearchOutput>> {
  const input = SearchInput.parse(raw);
  const { user, cart } = await loadUser(db, userId);
  const rules = combineRules(user, cart, input);

  // One city is about 500 dishes, so filtering here is fast and reuses the same rules as the cart.
  const rows = await db.select({ restaurant: restaurantColumns, dish: dishes }).from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(and(eq(restaurants.city, user.city), eq(restaurants.isOpen, true)));

  const query = queryMatcher(input.query);
  const found = new Map<string, z.infer<typeof SearchOutput>['restaurants'][number]>();
  const reasons = new Set<string>();
  let hiddenCount = 0;
  const others: (NonNullable<z.infer<typeof SearchOutput>['alternatives']>[number] & { closeness: number })[] = [];

  for (const { restaurant: r, dish: d } of rows) {
    const eta = etaMinutes(d.prepMinutes, distanceKm(user, r));
    const fitsFilters = (query.fitsWords(d) || query.namesRestaurant(r))
      && (!input.veg_only || d.vegType === 'veg')
      && d.price <= (input.max_price ?? Infinity)
      && d.rating >= (input.min_rating ?? 0)
      && eta <= (input.max_eta_minutes ?? Infinity)
      && d.spiceLevel >= (input.min_spice ?? 0)
      && d.spiceLevel <= (input.max_spice ?? 5);
    if (!fitsFilters) continue;
    const wanted = (query.named(d, r) || query.namesRestaurant(r)) && (!input.cuisine || hasAll(r.cuisine, words(input.cuisine)));

    const dish = toDish(d);
    // Reasons drop the size, so "Prawn Curry (Large)" and "(Combo)" give one reason, not two.
    const problems = dishProblems({ ...dish, name: plainName(d.name) }, rules);
    if (!wanted) {
      if (!problems.length) others.push({ ...dish, restaurant_name: r.name, eta_minutes: eta, closeness: query.closeness(d, r) });
      continue;
    }
    if (problems.length) {
      hiddenCount += 1;
      problems.forEach((p) => reasons.add(p.message));
      continue;
    }
    const entry = found.get(r.id) ?? { ...toRestaurant(r, user), eta_minutes: eta, dishes: [] };
    entry.eta_minutes = Math.min(entry.eta_minutes, eta);
    entry.dishes.push({ ...dish, eta_minutes: eta });
    found.set(r.id, entry);
  }

  const results = [...found.values()]
    .sort((a, b) => b.rating - a.rating || a.eta_minutes - b.eta_minutes || a.id.localeCompare(b.id))
    .slice(0, input.limit);
  for (const r of results) {
    r.dishes = r.dishes
      .sort((a, b) => b.rating - a.rating || a.price - b.price || a.id.localeCompare(b.id))
      .slice(0, DISHES_PER_RESTAURANT);
  }
  const hidden = { count: hiddenCount, reasons: [...reasons].slice(0, MAX_HIDDEN_REASONS) };
  if (results.length) return { restaurants: results, hidden };

  // Nothing matched, so say what would fit. Without this, models answered "not available" and named nothing.
  const names = new Set<string>();
  const alternatives = others
    .sort((a, b) => b.closeness - a.closeness || b.rating - a.rating || a.price - b.price || a.id.localeCompare(b.id))
    .filter((d) => !names.has(plainName(d.name)) && names.add(plainName(d.name))) // three different dishes, not three sizes
    .slice(0, MAX_ALTERNATIVES)
    .map(({ closeness: _, ...dish }) => dish);
  return { restaurants: [], hidden, alternatives };
}

export async function getMenu(
  db: Db, userId: string, raw: z.input<typeof MenuInput>,
): Promise<z.infer<typeof MenuOutput>> {
  const input = MenuInput.parse(raw);
  const { user, cart } = await loadUser(db, userId);
  const rules = combineRules(user, cart);
  const [row] = await db.select(restaurantColumns).from(restaurants).where(eq(restaurants.id, input.restaurant_id));
  if (!row) throw new AppError('NOT_FOUND', `No restaurant with id ${input.restaurant_id}`);

  const restaurant = toRestaurant(row, user);
  const closedOrFar = restaurantProblems(restaurant, user.city);
  const query = queryMatcher(input.query);
  const menu = await db.select().from(dishes).where(eq(dishes.restaurantId, row.id)).orderBy(dishes.id);
  return {
    restaurant,
    dishes: menu.filter((d) => query.namesRestaurant(row) || (query.fitsWords(d) && query.named(d, row))).map((d) => {
      const dish = toDish(d);
      const blocked = [...dishProblems(dish, rules), ...closedOrFar].map((p) => p.message);
      return { ...dish, allowed: blocked.length === 0, blocked_reasons: blocked };
    }),
  };
}
