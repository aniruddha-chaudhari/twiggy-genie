import type { ReactNode } from 'react';
import type { PlaceResult } from '../lib/api.js';
import type { Genie, Preview } from '../lib/genie.js';
import { clock, REASON_LABELS, rupees } from '../lib/labels.js';
import { BillLines } from './BillLines.js';
import { ErrorNote } from './ErrorNote.js';

const reasonText = (reasons: PlaceResult['reasons'] = []) =>
  reasons.map((reason) => REASON_LABELS[reason]).join(' and ');

export function PreviewCard({ preview, genie }: { preview: Preview; genie: Genie }) {
  return (
    <section className="card order-card" aria-label="Order preview">
      <p className="chip">Not ordered yet</p>
      <h2>Check your order</h2>
      <p>{preview.cart.restaurant?.name}</p>
      <BillLines cart={preview.cart} />
      <dl className="rules">
        <div><dt>Deliver to</dt><dd>{preview.address}</dd></div>
        <div><dt>Arrives in</dt><dd>about {preview.eta_minutes} min</dd></div>
      </dl>
      {preview.requires_second_confirmation && (
        <p>You will be asked once more, because the total is {reasonText(preview.reasons)}.</p>
      )}
      <ConfirmButton id={preview.confirmation_id} genie={genie} note={`Nothing is ordered until you confirm. Valid until ${clock(preview.expires_at)}.`}>
        Confirm order, {rupees(preview.cart.total)}
      </ConfirmButton>
    </section>
  );
}

export function SecondConfirmationCard({ id, reasons, genie }: { id: string; reasons: PlaceResult['reasons']; genie: Genie }) {
  const total = genie.preview && rupees(genie.preview.cart.total);
  return (
    <section className="card order-card urgent" aria-label="Second confirmation">
      <p className="chip warn">Needs a second yes</p>
      <h2>Are you sure?</h2>
      <p>We ask twice because the total is {reasonText(reasons)}.</p>
      <ConfirmButton id={id} genie={genie} note="Changed your mind? Tell Genie what to change.">
        Yes, place the {total} order
      </ConfirmButton>
    </section>
  );
}

/** Works only for the newest confirmation id. Older cards stay visible as history. */
function ConfirmButton({ id, genie, note, children }: { id: string; genie: Genie; note: string; children: ReactNode }) {
  async function onClick() {
    await genie.confirm(id);
    // The button is gone now, so give keyboard users a sensible place to continue from.
    document.getElementById('conversation')?.focus({ preventScroll: true });
  }

  if (genie.confirmError?.id === id) {
    return (
      <ErrorNote
        code={genie.confirmError.code}
        retryLabel="Get a new preview"
        onRetry={() => genie.send('Show me the order preview again.')}
      />
    );
  }
  if (genie.openConfirmationId !== id) return <p className="closed">This preview is closed.</p>;
  return (
    <>
      <button type="button" className="button blue wide" disabled={genie.busy} onClick={onClick}>
        {genie.confirming ? 'Placing order…' : children}
      </button>
      <p className="fine-print">{note}</p>
    </>
  );
}
