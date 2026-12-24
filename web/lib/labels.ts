import type { ALLERGENS, City, Diet, Order } from '../../src/contract.js';

// Display names. The Record types keep these lists in step with the contract,
// without shipping its Zod schemas to the browser.
export type KnownAllergen = (typeof ALLERGENS)[number];

export const DIET_LABELS: Record<Diet, string> = {
  nonveg: 'Everything', eggetarian: 'Veg and egg', veg: 'Vegetarian', jain: 'Jain',
};
export const ALLERGEN_LABELS: Record<KnownAllergen, string> = {
  dairy: 'Dairy', gluten: 'Gluten', soy: 'Soy', peanut: 'Peanut',
  tree_nut: 'Tree nuts', egg: 'Egg', shellfish: 'Shellfish', fish: 'Fish',
};
const CITY_LABELS: Record<City, string> = {
  Bengaluru: 'Bengaluru', Mumbai: 'Mumbai', Delhi: 'Delhi', Hyderabad: 'Hyderabad', Chennai: 'Chennai', Pune: 'Pune',
};
export const CITY_NAMES = Object.keys(CITY_LABELS) as City[];

export const STATUS_LABELS: Record<Order['status'], string> = {
  PLACED: 'Order placed', ACCEPTED: 'Accepted by the restaurant', PREPARING: 'Being cooked',
  OUT_FOR_DELIVERY: 'Out for delivery', DELIVERED: 'Delivered', CANCELLED: 'Cancelled',
};
export const REASON_LABELS = {
  ABOVE_2000: 'above ₹2,000',
  OVER_BUDGET: 'above the budget in your profile',
};

export const allergenLabel = (name: string) => ALLERGEN_LABELS[name as KnownAllergen] ?? name;
export const rupees = (amount: number) => `₹${amount.toLocaleString('en-IN')}`;
export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
export const isFinished = (order: Order) => order.status === 'DELIVERED' || order.status === 'CANCELLED';
