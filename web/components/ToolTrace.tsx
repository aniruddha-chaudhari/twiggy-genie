import { ERROR_TEXT } from '../lib/errors.js';
import type { ToolCall } from '../lib/genie.js';
import { rupees, STATUS_LABELS } from '../lib/labels.js';
import { VegMark } from './VegMark.js';

const RUNNING: Record<ToolCall['name'], string> = {
  search_restaurants: 'Searching restaurants…', get_menu: 'Reading the menu…', add_to_cart: 'Updating the cart…',
  view_cart: 'Checking the cart…', preview_order: 'Preparing a preview…', place_order: 'Placing the order…',
  track_order: 'Checking the order…', cancel_order: 'Cancelling the order…',
};

/** One line saying what Genie did. Opens to show the dishes found and the exact tool call. */
export function ToolTrace({ call }: { call: ToolCall }) {
  const state = call.error ? 'failed' : call.output ? 'done' : 'running';
  return (
    <details className={`trace ${state}`}>
      <summary>{summarise(call)}</summary>
      {call.name === 'search_restaurants' && call.output && (
        <ul>
          {call.output.restaurants.map((restaurant) => (
            <li key={restaurant.id}>
              <strong>{restaurant.name}</strong>, rated {restaurant.rating}, {restaurant.eta_minutes} min
              <ul>
                {restaurant.dishes.map((dish) => (
                  <li key={dish.id}><VegMark type={dish.veg_type} /> {dish.name}, {rupees(dish.price)}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      <pre>{call.name} {JSON.stringify(call.input, null, 2)}</pre>
    </details>
  );
}

function summarise(call: ToolCall): string {
  if (call.error) return ERROR_TEXT[call.error];
  if (!call.output) return RUNNING[call.name] ?? 'Working…';

  switch (call.name) {
    case 'search_restaurants': {
      const { restaurants, hidden } = call.output;
      const found = `Found ${restaurants.length} ${restaurants.length === 1 ? 'restaurant' : 'restaurants'}`;
      const query = call.input.query ? ` for “${String(call.input.query)}”` : '';
      const left = hidden.count > 0
        ? `. Left out ${hidden.count} ${hidden.count === 1 ? 'dish that breaks' : 'dishes that break'} your rules` : '';
      return `${found}${query}${left}`;
    }
    case 'get_menu': return `Read the menu of ${call.output.restaurant.name}`;
    case 'add_to_cart': return `Updated the cart, now ${rupees(call.output.cart.total)}`;
    case 'view_cart': return `Checked the cart, ${rupees(call.output.cart.total)}`;
    case 'preview_order': return 'Prepared a preview. Nothing ordered yet';
    case 'place_order': return call.output.status === 'placed' ? 'Sent the order to the restaurant' : 'Not placed yet. Needs a second yes';
    case 'track_order': return `Checked the order: ${STATUS_LABELS[call.output.order.status]}`;
    case 'cancel_order': return 'Order cancelled';
    default: return 'Done';
  }
}
