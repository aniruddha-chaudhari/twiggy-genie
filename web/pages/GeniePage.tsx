import { useEffect, useRef, useState } from 'react';
import type { Cart, Profile } from '../../src/contract.js';
import { CartPanel } from '../components/CartPanel.js';
import { ChatMessage } from '../components/ChatMessage.js';
import { Composer } from '../components/Composer.js';
import { ErrorNote } from '../components/ErrorNote.js';
import { OrderTracker } from '../components/OrderTracker.js';
import { api } from '../lib/api.js';
import type { Genie, GenieMessage } from '../lib/genie.js';
import { isFinished, rupees, STATUS_LABELS } from '../lib/labels.js';
import { useOrder } from '../lib/useOrder.js';
import { Sprite } from '../pixels/Sprite.js';
import type { SpriteName } from '../pixels/sprites.js';

const SUGGESTIONS: { text: string; sprite: SpriteName }[] = [
  { text: 'Something spicy under ₹300', sprite: 'chilli' },
  { text: 'Veg dinner for two', sprite: 'bowl' },
  { text: 'Kuch halka sa khana hai', sprite: 'chai' },
  { text: 'Get me my usual', sprite: 'lamp' },
];

export function GeniePage({ genie, profile }: { genie: Genie; profile: Profile }) {
  const cart = useCart(genie.finishedCalls);
  const unfinishedOrderId = useUnfinishedOrder();
  const { order, connected } = useOrder(genie.orderId ?? unfinishedOrderId);
  const [sideOpen, setSideOpen] = useState(false); // phones only; wide screens always show it
  const log = useStickyScroll(genie.messages, genie.error);

  const count = cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  const cartSummary = count > 0 ? `Cart: ${count} ${count === 1 ? 'dish' : 'dishes'}, ${rupees(cart!.total)}` : 'Cart is empty';
  const summary = order && !isFinished(order) ? `Order: ${STATUS_LABELS[order.status]}` : cartSummary;

  /** Buttons beside the chat speak to Genie, so on a phone the chat must be visible again. */
  function ask(text: string) {
    setSideOpen(false);
    genie.send(text);
  }

  return (
    <main className="genie">
      <h1 className="visually-hidden">Order with Genie</h1>
      <button type="button" className="side-toggle" aria-expanded={sideOpen} aria-controls="side" onClick={() => setSideOpen(!sideOpen)}>
        <span>{summary}</span><span>{sideOpen ? 'Back to chat' : 'Show'}</span>
      </button>

      <div className={`chat ${sideOpen ? 'covered' : ''}`}>
        <div id="conversation" className="log" ref={log} role="log" aria-label="Conversation" aria-busy={genie.streaming} tabIndex={0}>
          {genie.messages.length === 0 && (
            <div className="welcome">
              <span className="bob"><Sprite name="genie" size={72} /></span>
              <p className="big">Hi {profile.name}, what are we eating?</p>
              <p>Say it your way, in English or Hinglish. I search {profile.city}, keep to your diet and allergies, and order only after you say yes.</p>
              <ul className="suggestions">
                {SUGGESTIONS.map(({ text, sprite }) => (
                  <li key={text}><button type="button" className="button" onClick={() => ask(text)}><Sprite name={sprite} size={20} />{text}</button></li>
                ))}
              </ul>
            </div>
          )}
          {genie.messages.map((message) => <ChatMessage key={message.id} message={message} genie={genie} />)}
          {genie.modelsBusy && <button type="button" className="button" onClick={genie.retry}>Try again</button>}
          <ErrorNote code={genie.error} onRetry={genie.retry} />
        </div>
        <p className="working" role="status">
          {genie.streaming && <><Sprite name="genie" size={18} /> Genie is working <span className="dots"><i /><i /><i /></span></>}
        </p>
        <Composer genie={genie} />
      </div>

      <aside id="side" className={`side ${sideOpen ? 'open' : ''}`} aria-label="Cart and order">
        {order && <OrderTracker order={order} connected={connected} busy={genie.busy} onCancel={() => ask('Cancel my order.')} />}
        <CartPanel cart={cart} busy={genie.busy} onReview={() => ask('Show me the order preview.')} />
      </aside>
    </main>
  );
}

/** Reloads the cart each time a tool finishes. The server's cart is the only true one. */
function useCart(finishedCalls: number) {
  const [cart, setCart] = useState<Cart | null>(null);
  useEffect(() => {
    let current = true; // ignore a slow old reply that arrives after a newer one
    api.cart().then((next) => { if (current) setCart(next); }).catch(() => undefined);
    return () => { current = false; };
  }, [finishedCalls]);
  return cart;
}

/** After a page reload, picks up an order that is still on its way. */
function useUnfinishedOrder() {
  const [orderId, setOrderId] = useState<string | null>(null);
  useEffect(() => {
    api.orders().then((orders) => setOrderId(orders.find((order) => !isFinished(order))?.id ?? null)).catch(() => undefined);
  }, []);
  return orderId;
}

/** Keeps the newest message in view, unless the user has scrolled up to read. Sending always scrolls down. */
function useStickyScroll(messages: GenieMessage[], error: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  useEffect(() => {
    const log = ref.current!;
    const onScroll = () => { atBottom.current = log.scrollHeight - log.scrollTop - log.clientHeight < 80; };
    log.addEventListener('scroll', onScroll);
    return () => log.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => {
    if (atBottom.current || messages.at(-1)?.role === 'user') ref.current!.scrollTop = ref.current!.scrollHeight;
  }, [messages, error]);
  return ref;
}
