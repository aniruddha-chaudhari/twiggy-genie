import type { Cart } from '../../src/contract.js';
import { allergenLabel, DIET_LABELS, rupees } from '../lib/labels.js';
import { BillLines } from './BillLines.js';

type Props = { cart: Cart | null; busy: boolean; onReview: () => void };

export function CartPanel({ cart, busy, onReview }: Props) {
  return (
    <section className="slip white" aria-labelledby="cart-title">
      <h2 id="cart-title">Cart</h2>
      {!cart && <p>Loading your cart…</p>}
      {cart && cart.items.length === 0 && <p>Nothing here yet. Tell Genie what you feel like eating.</p>}
      {cart && cart.items.length > 0 && (
        <>
          <p>{cart.restaurant?.name}{cart.eta_minutes !== null && `, about ${cart.eta_minutes} min`}</p>
          <BillLines cart={cart} />
          <button type="button" className="button wide" disabled={busy} onClick={onReview}>Review order</button>
        </>
      )}
      {cart && <Rules rules={cart.rules} />}
    </section>
  );
}

/** The rules the server is enforcing on this cart, including any stated in chat. */
function Rules({ rules }: { rules: Cart['rules'] }) {
  const avoiding = [...rules.allergens, ...rules.unverified_allergens].map(allergenLabel);
  return (
    <dl className="rules">
      <div><dt>Diet</dt><dd>{DIET_LABELS[rules.diet]}</dd></div>
      <div><dt>Avoiding</dt><dd>{avoiding.join(', ') || 'Nothing'}</dd></div>
      {rules.max_total !== null
        ? <div><dt>Price limit</dt><dd>{rupees(rules.max_total)}</dd></div>
        : <div><dt>Budget</dt><dd>{rules.budget === null ? 'Not set' : rupees(rules.budget)}</dd></div>}
    </dl>
  );
}
