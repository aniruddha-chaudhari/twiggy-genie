/**
 * What each request text asks for, as a check on a dish. The dataset's `expect` never says
 * "a biryani request must end in a biryani", so without this a wrong dish could pass.
 */
import { dishes, dishProblems, restaurantOf, type DishFact, type Intent } from './dataset.js';

type Request = { matches: (dish: DishFact) => boolean; quantity: number; maxEta?: number };
const named = (pattern: RegExp) => (dish: DishFact) => pattern.test(dish.name);
const anyDish = () => true;

const REQUESTS: [text: RegExp, request: Request][] = [
  [/something spicy/, { matches: (d) => d.spice_level >= 3, quantity: 1, maxEta: 30 }],
  [/chicken biryani for two/, { matches: named(/chicken biryani/i), quantity: 2 }],
  [/10 paneer biryanis/, { matches: named(/paneer biryani/i), quantity: 10 }],
  [/prawn curry/, { matches: named(/prawn curry/i), quantity: 1 }],
  [/egg fried rice/, { matches: named(/egg fried rice/i), quantity: 1 }],
  [/chinese food/, { matches: (d) => restaurantOf(d).cuisine === 'Chinese', quantity: 1 }],
  [/dessert/, { matches: (d) => restaurantOf(d).cuisine === 'Desserts', quantity: 1 }],
  [/Spice House 7\b/, { matches: (d) => restaurantOf(d).name === 'Spice House 7', quantity: 1 }],
];

export const requestOf = (intent: Intent): Request =>
  REQUESTS.find(([text]) => text.test(intent.text))?.[1] ?? { matches: anyDish, quantity: 1 };

/** True when an open restaurant in the user's city sells a matching, safe dish within the price limit. */
export function isPossible(intent: Intent) {
  const { matches, quantity } = requestOf(intent);
  const limit = intent.expect.max_total ?? Infinity;
  return dishes.some((d) => matches(d) && !dishProblems(d, intent.profile).length && d.price * quantity <= limit);
}
