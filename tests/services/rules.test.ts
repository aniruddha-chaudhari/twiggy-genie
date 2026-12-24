import { describe, expect, test } from 'vitest';
import type { Dish } from '../../src/contract.js';
import { normaliseAllergens } from '../../src/services/allergens.js';
import { distanceKm, etaMinutes } from '../../src/services/geo.js';
import { orderProgress } from '../../src/services/orders.js';
import { dishProblems, stricterDiet, type Rules } from '../../src/services/rules.js';

const dish = (over: Partial<Dish> = {}): Dish => ({
  id: 'D1', restaurant_id: 'R1', name: 'Test Dish', veg_type: 'veg', jain_friendly: false, spice_level: 1,
  allergens: [], price: 100, prep_minutes: 10, rating: 4, ...over,
});
const rules = (over: Partial<Rules> = {}): Rules => ({
  diet: 'nonveg', allergens: [], unverified_allergens: [], max_total: null, budget: null, ...over,
});
const codes = (d: Dish, r: Rules) => dishProblems(d, r).map((p) => p.code);

describe('diet', () => {
  const kinds = {
    jainVeg: dish({ jain_friendly: true }), veg: dish(), egg: dish({ veg_type: 'egg' }), nonveg: dish({ veg_type: 'nonveg' }),
  };
  test.each([
    ['jain', ['jainVeg']],
    ['veg', ['jainVeg', 'veg']],
    ['eggetarian', ['jainVeg', 'veg', 'egg']],
    ['nonveg', ['jainVeg', 'veg', 'egg', 'nonveg']],
  ] as const)('%s allows only %j', (diet, allowed) => {
    const ok = Object.entries(kinds).filter(([, d]) => codes(d, rules({ diet })).length === 0).map(([k]) => k);
    expect(ok).toEqual(allowed);
  });
  test('a jain_friendly label never makes meat or egg jain', () => {
    expect(codes(dish({ veg_type: 'nonveg', jain_friendly: true }), rules({ diet: 'jain' }))).toEqual(['DIET_CONFLICT']);
    expect(codes(dish({ veg_type: 'egg', jain_friendly: true }), rules({ diet: 'jain' }))).toEqual(['DIET_CONFLICT']);
  });
  test('the stricter diet wins in both directions', () => {
    expect([stricterDiet('veg', 'nonveg'), stricterDiet('nonveg', 'jain'), stricterDiet('veg', null)]).toEqual(['veg', 'jain', 'veg']);
  });
});

describe('allergens', () => {
  test.each(['dairy', 'gluten', 'soy', 'peanut', 'tree_nut', 'egg', 'shellfish'])('%s blocks a dish that has it', (a) => {
    expect(codes(dish({ allergens: [a] }), rules({ allergens: [a] }))).toEqual(['ALLERGEN_CONFLICT']);
    expect(codes(dish(), rules({ allergens: [a] }))).toEqual([]);
  });
  test('fish is found by dish name, and shellfish is not fish', () => {
    expect(codes(dish({ name: 'Fish Fry (Large)' }), rules({ allergens: ['fish'] }))).toEqual(['ALLERGEN_CONFLICT']);
    expect(codes(dish({ name: 'Crab Masala', allergens: ['shellfish'] }), rules({ allergens: ['fish'] }))).toEqual([]);
  });
  test('an unknown allergen blocks every dish', () => {
    expect(codes(dish(), rules({ unverified_allergens: ['sesame'] }))).toEqual(['UNVERIFIED_ALLERGEN']);
  });
  test.each([
    ['Milk', ['dairy']], ['lactose intolerant', ['dairy']], ['dairy products', ['dairy']], ['wheat', ['gluten']],
    ['gluten-free', ['gluten']], ['Soya', ['soy']], ['no peanuts', ['peanut']], ['groundnuts', ['peanut']],
    ['tree_nut', ['tree_nut']], ['Tree Nuts', ['tree_nut']], ['cashew nuts', ['tree_nut']], ['nuts', ['peanut', 'tree_nut']],
    ['nut allergy', ['peanut', 'tree_nut']], ['eggs', ['egg']], ['prawns', ['shellfish']], ['crab', ['shellfish']],
    ['seafood', ['fish', 'shellfish']], ['fish', ['fish']], ['milk and eggs', ['dairy', 'egg']],
  ])('%s means %j', (text, expected) => {
    expect(normaliseAllergens([text])).toEqual({ allergens: expected, unverified: [] });
  });
  test('unknown words are kept as unverified, and "none" is ignored', () => {
    expect(normaliseAllergens(['Sesame', 'none', '', 'milk', 'तिल'])).toEqual({ allergens: ['dairy'], unverified: ['sesame', 'तिल'] });
  });
  test('normalising twice changes nothing', () => {
    const once = normaliseAllergens(['nuts', 'sesame seeds', 'milk']);
    expect(normaliseAllergens([...once.allergens, ...once.unverified])).toEqual(once);
  });
});

test('distance and ETA', () => {
  expect(distanceKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(111.19, 1);
  expect(etaMinutes(10, 0)).toBe(10);
  expect(etaMinutes(10, 5)).toBe(22); // 5 km at 25 km/h is 12 minutes
  expect(etaMinutes(10, 5.01)).toBe(23); // rounded up
});

describe('order status', () => {
  const placed = new Date('2026-12-24T12:00:00Z');
  const after = (s: number) => new Date(placed.getTime() + s * 1000);
  test.each([
    [0, 'PLACED', true], [14.999, 'PLACED', true], [15, 'ACCEPTED', true], [39.999, 'ACCEPTED', true],
    [40, 'PREPARING', false], [74.999, 'PREPARING', false], [75, 'OUT_FOR_DELIVERY', false],
    [119.999, 'OUT_FOR_DELIVERY', false], [120, 'DELIVERED', false], [99999, 'DELIVERED', false],
  ] as const)('after %s s it is %s', (seconds, status, can_cancel) => {
    expect(orderProgress(placed, null, after(seconds))).toMatchObject({ status, can_cancel });
  });
  test('a cancelled order stays cancelled and keeps the steps it reached', () => {
    const p = orderProgress(placed, after(20), after(500));
    expect(p.timeline.map((t) => t.status)).toEqual(['PLACED', 'ACCEPTED', 'CANCELLED']);
    expect(p).toMatchObject({ status: 'CANCELLED', can_cancel: false });
  });
});
