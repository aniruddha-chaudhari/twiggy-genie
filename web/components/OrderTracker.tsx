import type { Order } from '../../src/contract.js';
import { Sprite } from '../pixels/Sprite.js';
import { clock, rupees, STATUS_LABELS } from '../lib/labels.js';

const STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;

type Props = { order: Order; connected: boolean; busy: boolean; onCancel: () => void };

export function OrderTracker({ order, connected, busy, onCancel }: Props) {
  // A cancelled order shows only the steps it reached, then the cancellation.
  const steps = order.status === 'CANCELLED' ? order.timeline.map((entry) => entry.status) : STEPS;
  const reachedAt = new Map(order.timeline.map((entry) => [entry.status, entry.at]));

  return (
    <section className="card" aria-labelledby="order-title">
      <p className={`chip ${order.status === 'CANCELLED' ? 'warn' : order.status === 'DELIVERED' ? 'done' : 'live'}`} role="status">
        {STATUS_LABELS[order.status]}
      </p>
      <h2 id="order-title">Your order</h2>
      <p>{order.restaurant.name}, {rupees(order.total)}</p>
      {order.status !== 'CANCELLED' && (
        <div className="road" style={{ '--progress': STEPS.indexOf(order.status) / (STEPS.length - 1) }}>
          <Sprite name="scooter" size={45} />
        </div>
      )}
      <ol className="steps">
        {steps.map((step) => {
          const at = reachedAt.get(step);
          return (
            <li key={step} className={at ? 'reached' : undefined} aria-current={step === order.status ? 'step' : undefined}>
              <span>{STATUS_LABELS[step]}</span>
              {at && <time dateTime={at}>{clock(at)}</time>}
            </li>
          );
        })}
      </ol>
      {!connected && <p role="status">Connection lost. Reconnecting…</p>}
      {order.can_cancel && (
        <button type="button" className="button wide" disabled={busy} onClick={onCancel}>Cancel order</button>
      )}
      <p className="fine-print">Simulated delivery, sped up to about 2 minutes. No real food is on its way.</p>
    </section>
  );
}
