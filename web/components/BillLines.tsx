import type { Cart } from '../../src/contract.js';
import { rupees } from '../lib/labels.js';
import { VegMark } from './VegMark.js';

/** Dishes and total, laid out like a restaurant bill. Used by the cart and the preview. */
export function BillLines({ cart }: { cart: Cart }) {
  return (
    <table className="bill-lines">
      <caption className="visually-hidden">Dishes from {cart.restaurant?.name}</caption>
      <thead className="visually-hidden">
        <tr><th scope="col">Dish</th><th scope="col">Quantity</th><th scope="col">Price</th></tr>
      </thead>
      <tbody>
        {cart.items.map(({ dish, quantity, line_total }) => (
          <tr key={dish.id}>
            <td><VegMark type={dish.veg_type} /> {dish.name}</td>
            <td className="number">× {quantity}</td>
            <td className="number">{rupees(line_total)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr><th scope="row" colSpan={2}>Total</th><td className="number">{rupees(cart.total)}</td></tr>
      </tfoot>
    </table>
  );
}
