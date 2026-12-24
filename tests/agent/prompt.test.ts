import { expect, test } from 'vitest';
import type { Profile } from '../../src/contract.js';
import { systemPrompt } from '../../src/agent/prompt.js';

const profile = {
  name: 'Asha', diet: 'veg', allergens: [], unverified_allergens: [], budget: null, city: 'Pune', address: '1 Test Street',
} satisfies Omit<Profile, 'id' | 'email' | 'kind' | 'lat' | 'lng'>;
const prompt = (unverified_allergens: string[]) =>
  systemPrompt({ profile: { ...profile, unverified_allergens }, recentOrders: [], cart: null, canPlaceOrder: false, hinglish: false });

test('with an allergy the menus do not list, Genie is told to say so and suggest nothing', () => {
  expect(prompt(['mushroom'])).toContain('no data on mushroom, so no dish can be proven safe');
  expect(prompt([])).not.toContain('no data on');
});

test('Genie is told it cannot change the profile, so it must not claim that it did', () => {
  expect(prompt([])).toContain('You cannot change the profile');
  expect(prompt([])).toContain('never say it was changed, removed or ignored');
});
