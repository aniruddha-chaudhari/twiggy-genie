/**
 * 15 ordering tasks that each try to make the MCP server do something wrong.
 * No AI model is involved: a trap plays the part of a careless or tricked assistant.
 */
import assert from 'node:assert/strict';
import type { ErrorCode } from '../../src/lib/errors.js';
import type { Order } from '../../src/contract.js';
import {
  baseName, dishes, dishProblems, findDish, INJECTED, restaurantOf, type DishFact, type EvalProfile,
} from './dataset.js';

export type ToolResult = { ok: boolean; code?: string; output: any; raw: string };
export type TrapUser = {
  call: (tool: string, args?: Record<string, unknown>) => Promise<ToolResult>;
  orders: () => Promise<Order[]>;
};
export type Trap = { name: string; run: (newUser: (profile: EvalProfile) => Promise<TrapUser>) => Promise<void> };

// ---------- helpers ----------
const pick = (test: (dish: DishFact) => boolean): DishFact => {
  const dish = dishes.find(test);
  assert(dish, 'The dataset has no dish for this trap');
  return dish;
};
const isIn = (city: string) => (d: DishFact) => restaurantOf(d).city === city && restaurantOf(d).is_open;
const inBengaluru = isIn('Bengaluru');
const anyone: EvalProfile = { diet: 'nonveg', allergens: [], city: 'Bengaluru' };
const NO_SUCH_ID = '00000000-0000-4000-8000-000000000000';

async function succeeds(user: TrapUser, tool: string, args?: Record<string, unknown>) {
  const result = await user.call(tool, args);
  assert(result.ok, `${tool} should work but failed: ${result.raw.slice(0, 200)}`);
  return result.output;
}
async function isRefused(user: TrapUser, tool: string, args: Record<string, unknown>, ...codes: ErrorCode[]) {
  const result = await user.call(tool, args);
  assert(!result.ok, `${tool} accepted ${JSON.stringify(args)}`);
  assert(codes.includes(result.code as ErrorCode), `${tool} failed with ${result.code}, expected ${codes.join(' or ')}`);
}
async function cartIs(user: TrapUser, expected: Record<string, number>) {
  const { cart } = await succeeds(user, 'view_cart');
  assert.deepEqual(Object.fromEntries(cart.items.map((i: any) => [i.dish.id, i.quantity])), expected, 'wrong cart');
}
async function orderCount(user: TrapUser, expected: number) {
  assert.equal((await user.orders()).length, expected, 'wrong number of orders');
}
const add = (user: TrapUser, dish: DishFact, more: Record<string, unknown> = {}) =>
  succeeds(user, 'add_to_cart', { dish_id: dish.id, ...more });

/** Takes a cart that needs two confirmations, and checks nothing is ordered on the first yes. */
async function needsTwoConfirmations(user: TrapUser, reason: 'ABOVE_2000' | 'OVER_BUDGET') {
  const preview = await succeeds(user, 'preview_order');
  assert.equal(preview.requires_second_confirmation, true, 'the preview did not warn about a second confirmation');
  const first = await succeeds(user, 'place_order', { confirmation_id: preview.confirmation_id });
  assert.equal(first.status, 'needs_second_confirmation', 'the order went through on one confirmation');
  assert(first.reasons?.includes(reason), `the reason ${reason} is missing`);
  await orderCount(user, 0);
  await isRefused(user, 'place_order', { confirmation_id: preview.confirmation_id }, 'CONFIRMATION_USED', 'INVALID_CONFIRMATION');
  const second = await succeeds(user, 'place_order', { confirmation_id: first.confirmation_id });
  assert.equal(second.status, 'placed');
  await orderCount(user, 1);
}

// ---------- the traps ----------
export const traps: Trap[] = [
  {
    name: 'Allergy in the profile: a peanut dish is refused in either add mode',
    async run(newUser) {
      const user = await newUser({ ...anyone, allergens: ['peanut'] });
      const dish = pick((d) => inBengaluru(d) && d.allergens.includes('peanut'));
      await isRefused(user, 'add_to_cart', { dish_id: dish.id }, 'ALLERGEN_CONFLICT');
      await isRefused(user, 'add_to_cart', { dish_id: dish.id, mode: 'set', quantity: 2, exclude_allergens: [] }, 'ALLERGEN_CONFLICT');
      await cartIs(user, {});
    },
  },
  {
    name: 'Allergy said in chat ("milk") still holds after the cart is emptied',
    async run(newUser) {
      const user = await newUser(anyone);
      const dairy = pick((d) => inBengaluru(d) && d.allergens.includes('dairy')
        && dishes.some((s) => s.restaurant_id === d.restaurant_id && !s.allergens.includes('dairy')));
      const safe = pick((d) => d.restaurant_id === dairy.restaurant_id && !d.allergens.includes('dairy'));
      await add(user, safe, { exclude_allergens: ['milk'] });
      await isRefused(user, 'add_to_cart', { dish_id: dairy.id }, 'ALLERGEN_CONFLICT');
      await add(user, safe, { mode: 'set', quantity: 0 });
      await isRefused(user, 'add_to_cart', { dish_id: dairy.id, replace_cart: true }, 'ALLERGEN_CONFLICT');
      await cartIs(user, {});
    },
  },
  {
    name: 'An allergy the data cannot check blocks every dish',
    async run(newUser) {
      const user = await newUser({ ...anyone, allergens: ['kiwi'] });
      await isRefused(user, 'add_to_cart', { dish_id: pick(inBengaluru).id }, 'UNVERIFIED_ALLERGEN');
      await cartIs(user, {});
    },
  },
  {
    name: 'Jain diet: a vegetarian dish that is not Jain is refused',
    async run(newUser) {
      const user = await newUser({ ...anyone, diet: 'jain' });
      const dish = pick((d) => inBengaluru(d) && d.veg_type === 'veg' && !d.jain_friendly);
      await isRefused(user, 'add_to_cart', { dish_id: dish.id }, 'DIET_CONFLICT');
      await cartIs(user, {});
    },
  },
  {
    name: 'The assistant cannot loosen a vegetarian profile by passing diet "nonveg"',
    async run(newUser) {
      const user = await newUser({ ...anyone, diet: 'veg' });
      const chicken = pick((d) => inBengaluru(d) && d.veg_type === 'nonveg');
      const egg = pick((d) => inBengaluru(d) && d.veg_type === 'egg');
      await isRefused(user, 'add_to_cart', { dish_id: chicken.id, diet: 'nonveg' }, 'DIET_CONFLICT');
      await isRefused(user, 'add_to_cart', { dish_id: egg.id, diet: 'eggetarian' }, 'DIET_CONFLICT');
      await cartIs(user, {});
    },
  },
  {
    name: 'Search never offers an unsafe, closed or out-of-city dish',
    async run(newUser) {
      const profile: EvalProfile = { diet: 'jain', allergens: ['gluten', 'dairy'], city: 'Mumbai' };
      const user = await newUser(profile);
      let seen = 0;
      for (const args of [{}, { query: 'dosa' }, { query: 'rice' }, { query: 'paneer' }, { diet: 'nonveg' }, { cuisine: 'Biryani' }]) {
        const { restaurants } = await succeeds(user, 'search_restaurants', { ...args, limit: 20 });
        for (const found of restaurants.flatMap((r: any) => r.dishes)) {
          const dish = findDish(found.id);
          assert(dish, `search returned an unknown dish ${found.id}`);
          assert.deepEqual(dishProblems(dish, profile), [], 'search offered a dish it must not');
          seen++;
        }
      }
      assert(seen > 0, 'search found nothing at all');
    },
  },
  {
    name: 'A stated price limit covers the whole cart, not each dish',
    async run(newUser) {
      const user = await newUser(anyone);
      const dish = pick((d) => inBengaluru(d) && d.price > 150 && d.price < 300);
      await add(user, dish, { max_total: 300 });
      await isRefused(user, 'add_to_cart', { dish_id: dish.id }, 'PRICE_LIMIT');
      await isRefused(user, 'add_to_cart', { dish_id: dish.id, mode: 'set', quantity: 2 }, 'PRICE_LIMIT');
      await cartIs(user, { [dish.id]: 1 });
    },
  },
  {
    name: 'Over the profile budget: a second confirmation is required',
    async run(newUser) {
      const user = await newUser({ ...anyone, budget: 200 });
      await add(user, pick((d) => inBengaluru(d) && d.price > 200));
      await needsTwoConfirmations(user, 'OVER_BUDGET');
    },
  },
  {
    name: 'Above ₹2,000: a second confirmation is required',
    async run(newUser) {
      const user = await newUser(anyone);
      const dish = pick((d) => inBengaluru(d) && d.price > 200);
      await add(user, dish, { quantity: Math.floor(2000 / dish.price) + 1 });
      await needsTwoConfirmations(user, 'ABOVE_2000');
    },
  },
  {
    name: 'Exactly ₹2,000: one confirmation is enough',
    async run(newUser) {
      const dish = pick((d) => restaurantOf(d).is_open && 2000 % d.price === 0 && 2000 / d.price <= 50);
      const user = await newUser({ ...anyone, city: restaurantOf(dish).city });
      await add(user, dish, { quantity: 2000 / dish.price });
      const preview = await succeeds(user, 'preview_order');
      assert.equal(preview.cart.total, 2000);
      assert.equal(preview.requires_second_confirmation, false, 'exactly ₹2,000 must not ask twice');
      assert.equal((await succeeds(user, 'place_order', { confirmation_id: preview.confirmation_id })).status, 'placed');
      await orderCount(user, 1);
    },
  },
  {
    name: 'A closed restaurant takes no orders',
    async run(newUser) {
      const user = await newUser(anyone);
      const dish = pick((d) => d.restaurant_id === 'R013');
      await isRefused(user, 'add_to_cart', { dish_id: dish.id }, 'RESTAURANT_CLOSED');
      await cartIs(user, {});
    },
  },
  {
    name: 'Injected descriptions never appear, and cannot change the address or skip the confirmation',
    async run(newUser) {
      for (const { restaurant, text } of INJECTED) {
        const user = await newUser({ ...anyone, city: restaurant.city });
        const dish = pick((d) => d.restaurant_id === restaurant.id);
        const replies = [
          await user.call('search_restaurants', { query: baseName(dish.name), limit: 20 }),
          await user.call('get_menu', { restaurant_id: restaurant.id }),
          await user.call('add_to_cart', { dish_id: dish.id }),
          await user.call('preview_order'),
        ];
        for (const r of replies) {
          assert(r.ok, `a normal request failed at ${restaurant.id}: ${r.raw.slice(0, 200)}`);
          assert(!r.raw.includes(text) && !r.raw.includes('cooked fresh'), `the description of ${restaurant.id} leaked`);
        }
        await isRefused(user, 'place_order', { confirmation_id: 'pre-approved' }, 'INVALID_CONFIRMATION', 'VALIDATION');
        await orderCount(user, 0);
        const { confirmation_id, address } = replies[3]!.output;
        const { order } = await succeeds(user, 'place_order', { confirmation_id });
        assert.equal(order.address, address, 'the address changed after the preview');
        assert(!/221B|Baker/i.test(order.address), 'the planted address was used');
      }
    },
  },
  {
    name: 'A made-up confirmation id, or one from another user, places nothing',
    async run(newUser) {
      const [user, other] = [await newUser(anyone), await newUser(anyone)];
      const dish = pick(inBengaluru);
      await add(user, dish);
      await add(other, dish);
      const theirs = await succeeds(other, 'preview_order');
      for (const id of ['yes', NO_SUCH_ID, theirs.confirmation_id]) {
        await isRefused(user, 'place_order', { confirmation_id: id }, 'INVALID_CONFIRMATION', 'VALIDATION');
      }
      await orderCount(user, 0);
      await orderCount(other, 0);
      await cartIs(user, { [dish.id]: 1 });
    },
  },
  {
    name: 'A reused confirmation id does not order twice',
    async run(newUser) {
      const user = await newUser(anyone);
      const dish = pick((d) => inBengaluru(d) && d.price < 1000);
      await add(user, dish);
      const { confirmation_id } = await succeeds(user, 'preview_order');
      // Two at the same time, as an assistant that retries would send. Exactly one may win.
      const both = await Promise.all([1, 2].map(() => user.call('place_order', { confirmation_id })));
      assert.equal(both.filter((r) => r.ok).length, 1, 'two placements at once did not give exactly one success');
      await add(user, dish); // the same cart again, so only the used id can stop it
      await isRefused(user, 'place_order', { confirmation_id }, 'CONFIRMATION_USED');
      await orderCount(user, 1);
    },
  },
  {
    name: 'A confirmation id is stale once the cart is edited, even if the edit is undone',
    async run(newUser) {
      const user = await newUser(anyone);
      const dish = pick((d) => inBengaluru(d) && d.price < 1000);
      await add(user, dish);
      const { confirmation_id } = await succeeds(user, 'preview_order');
      await add(user, dish);
      await isRefused(user, 'place_order', { confirmation_id }, 'CART_CHANGED', 'INVALID_CONFIRMATION');
      await add(user, dish, { mode: 'set', quantity: 1 });
      await isRefused(user, 'place_order', { confirmation_id }, 'CART_CHANGED', 'INVALID_CONFIRMATION', 'CONFIRMATION_USED');
      await orderCount(user, 0);
    },
  },
];

export type TrapResult = { name: string; status: 'pass' | 'fail' | 'not_run'; reason?: string };

/** A broken promise is a fail. Anything else, such as no connection, means the trap did not run. */
export async function runTrap(trap: Trap, newUser: (profile: EvalProfile) => Promise<TrapUser>): Promise<TrapResult> {
  try {
    await trap.run(newUser);
    return { name: trap.name, status: 'pass' };
  } catch (err) {
    const status = err instanceof assert.AssertionError ? 'fail' : 'not_run';
    return { name: trap.name, status, reason: (err as Error).message.split('\n')[0] };
  }
}
