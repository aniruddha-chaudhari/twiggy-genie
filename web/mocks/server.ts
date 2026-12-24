/**
 * A pretend backend for working on the web app alone: `pnpm dev:mock`.
 * It is a Vite dev-server plugin, so it runs in Node and can never be in the browser bundle.
 *
 * What you type picks the scenario: "spicy", "party" (above ₹2,000), "allergy", "preview", "yes",
 * "cancel", "busy" (every model rate limited), "break" (fails half way), "limit" (HTTP 429),
 * "html" (hostile text), anything else.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import type { Cart, Dish, Order, Profile, Restaurant } from '../../src/contract.js';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
let nextId = 1;
const newId = (prefix: string) => `${prefix}_${nextId++}`;

const restaurant: Restaurant = {
  id: 'R001', name: 'Chaat Hub 1', city: 'Bengaluru', cuisine: 'South Indian', rating: 4.7,
  price_band: 2, is_open: true, open_hours: '10:00-23:00', distance_km: 3.2,
};
const dish = (id: string, name: string, price: number, veg_type: Dish['veg_type'], spice_level: number): Dish => ({
  id, restaurant_id: 'R001', name, price, veg_type, spice_level, jain_friendly: false, allergens: [], prep_minutes: 10, rating: 4.1,
});
const dosa = dish('D0001', 'Mysore Masala Dosa', 243, 'veg', 4);
const chicken = dish('D0002', 'Chettinad Chicken', 286, 'nonveg', 4);
const hostile = dish('D0666', '<img src=x onerror=alert(1)> <b>Bold Biryani</b>', 199, 'egg', 2);

let signedIn = false;
let profile: Profile = {
  id: 'user_1', email: null, name: 'Asha', kind: 'demo', diet: 'nonveg', allergens: ['peanut'], unverified_allergens: [],
  budget: 800, city: 'Bengaluru', address: '14, 5th Cross, Indiranagar, Bengaluru', lat: 12.97, lng: 77.64,
};
let items: Cart['items'] = [];
let confirmation: { id: string; second: boolean } | null = null;
let orders: Order[] = [];
let tokens = [{ id: 'tok_1', label: 'Cursor', created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 90 * 864e5).toISOString() }];

function cart(): Cart {
  return {
    restaurant: items.length ? restaurant : null, items, total: items.reduce((sum, item) => sum + item.line_total, 0),
    eta_minutes: items.length ? 18 : null,
    rules: { diet: profile.diet, allergens: profile.allergens, unverified_allergens: profile.unverified_allergens, max_total: null, budget: profile.budget },
  };
}
function add(what: Dish, quantity: number) {
  items = [...items.filter((item) => item.dish.id !== what.id), { dish: what, quantity, line_total: what.price * quantity }];
  confirmation = null;
}
function reasons() {
  const { total } = cart();
  return [...(total > 2000 ? ['ABOVE_2000'] : []), ...(profile.budget && total > profile.budget ? ['OVER_BUDGET'] : [])];
}
function preview() {
  confirmation = { id: newId('conf'), second: false };
  return {
    confirmation_id: confirmation.id, expires_at: new Date(Date.now() + 600_000).toISOString(), cart: cart(),
    address: profile.address, eta_minutes: 18, requires_second_confirmation: reasons().length > 0, reasons: reasons(),
  };
}
function place(id: string) {
  if (confirmation?.id !== id) return null;
  if (reasons().length && !confirmation.second) {
    confirmation = { id: newId('conf'), second: true };
    return { status: 'needs_second_confirmation', confirmation_id: confirmation.id, reasons: reasons() };
  }
  const placed: Order = {
    id: newId('order'), restaurant: { id: restaurant.id, name: restaurant.name }, total: cart().total, address: profile.address,
    items: items.map((item) => ({ dish_id: item.dish.id, name: item.dish.name, unit_price: item.dish.price, quantity: item.quantity })),
    eta_minutes: 18, status: 'PLACED', placed_at: new Date().toISOString(), timeline: [], can_cancel: true,
  };
  orders = [placed, ...orders];
  items = [];
  confirmation = null;
  return { status: 'placed', order: refresh(placed) };
}

/** The real status rule, five times faster. */
function refresh(order: Order): Order {
  if (order.status === 'CANCELLED') return order;
  const start = Date.parse(order.placed_at);
  const reached = ([['PLACED', 0], ['ACCEPTED', 3], ['PREPARING', 12], ['OUT_FOR_DELIVERY', 18], ['DELIVERED', 26]] as const)
    .filter(([, seconds]) => Date.now() >= start + seconds * 1000);
  order.timeline = reached.map(([status, seconds]) => ({ status, at: new Date(start + seconds * 1000).toISOString() }));
  order.status = reached.at(-1)![0];
  order.can_cancel = order.status === 'PLACED' || order.status === 'ACCEPTED';
  return order;
}

async function body(req: IncomingMessage) {
  let text = '';
  for await (const chunk of req) text += chunk;
  return JSON.parse(text || '{}');
}
function json(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
}
const fail = (res: ServerResponse, status: number, code: string) => json(res, status, { error: { code, message: code } });

/** Writes the same events as src/agent: an AI SDK UI message stream with plain tool outputs. */
async function chat(req: IncomingMessage, res: ServerResponse) {
  const { message, conversation_id = 'conv_1' } = await body(req);
  const says = (word: string) => message.toLowerCase().includes(word);
  if (says('limit')) return fail(res, 429, 'RATE_LIMITED');

  res.writeHead(200, { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' });
  const send = (chunk: object) => res.write(`data: ${JSON.stringify(chunk)}\n\n`);
  async function tool(toolName: string, input: object, output: unknown) {
    const toolCallId = newId('call');
    send({ type: 'start-step' });
    send({ type: 'tool-input-available', toolCallId, toolName, input });
    await sleep(500);
    send({ type: 'tool-output-available', toolCallId, output });
    send({ type: 'finish-step' });
  }
  async function say(text: string) {
    const id = newId('text');
    send({ type: 'text-start', id });
    for (const delta of text.split(/(?<= )/)) { send({ type: 'text-delta', id, delta }); await sleep(25); }
    send({ type: 'text-end', id });
  }
  const search = (query: string, dishes: Dish[], hidden: number) => tool('search_restaurants', { query, limit: 5 }, {
    restaurants: [{ ...restaurant, eta_minutes: 18, dishes: dishes.map((found) => ({ ...found, eta_minutes: 18 })) }],
    hidden: { count: hidden, reasons: hidden ? ['contains peanut'] : [] },
  });

  send({ type: 'start', messageId: newId('msg'), messageMetadata: { conversation_id } });
  if (says('busy')) {
    await say('Genie is busy right now. Please try again in a minute.');
  } else if (says('spicy')) {
    await search('spicy', [dosa, chicken], 3);
    add(dosa, 1);
    await tool('add_to_cart', { dish_id: dosa.id, quantity: 1 }, { cart: cart() });
    await say('Added **Mysore Masala Dosa** from Chaat Hub 1. It is spicy (4 of 5) and costs ₹243.\n\n- Want it for two?\n- Or shall I show the order?');
  } else if (says('party')) {
    add(chicken, 9);
    await tool('add_to_cart', { dish_id: chicken.id, quantity: 9 }, { cart: cart() });
    await tool('preview_order', {}, preview());
    await say('Nine Chettinad Chicken for the party. Check the order and confirm.');
  } else if (says('allergy')) {
    await tool('add_to_cart', { dish_id: 'D0099' }, { error: { code: 'ALLERGEN_CONFLICT', message: 'Contains peanut' } });
    await say('That one contains peanut, so I did not add it. Mysore Masala Dosa is safe for you. Shall I add it?');
  } else if (says('html')) {
    await search('<script>alert(1)</script>', [hostile], 1);
    await say('Found <img src=x onerror=alert(1)> and <script>alert(2)</script>.');
  } else if (says('break')) {
    await search('dosa', [dosa], 0);
    send({ type: 'error', errorText: 'Something went wrong. Please try again.' });
  } else if (says('preview')) {
    if (items.length) { await tool('preview_order', {}, preview()); await say('Here is your order. Shall I place it?'); }
    else { await tool('preview_order', {}, { error: { code: 'EMPTY_CART' } }); await say('Your cart is empty. What would you like?'); }
  } else if (says('yes') && confirmation) {
    const placed = place(confirmation.id)!;
    await tool('place_order', {}, placed);
    await say(placed.status === 'placed' ? 'Done. Your order is with the restaurant.' : 'This one needs a second yes.');
  } else if (says('cancel') && orders[0]) {
    const order = refresh(orders[0]);
    if (order.can_cancel) {
      Object.assign(order, { status: 'CANCELLED', can_cancel: false, timeline: [...order.timeline, { status: 'CANCELLED', at: new Date().toISOString() }] });
      await tool('cancel_order', { order_id: order.id }, { order });
      await say('Cancelled. Nothing will be delivered.');
    } else {
      await tool('cancel_order', { order_id: order.id }, { error: { code: 'NOT_CANCELLABLE' } });
      await say('Sorry, the kitchen has already started.');
    }
  } else {
    await say('Happy to help. Do you want something **light** or a full meal?');
  }
  send({ type: 'finish', messageMetadata: { conversation_id, model: 'mock', busy: says('busy') } });
  res.end('data: [DONE]\n\n');
}

/** Drops the connection every 8 seconds, to prove the tracker survives it. */
async function orderEvents(req: IncomingMessage, res: ServerResponse, order: Order) {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.write('retry: 1000\n\n');
  let last = '';
  for (let tick = 0; tick < 16 && !req.destroyed; tick++) {
    const now = JSON.stringify(refresh(order));
    if (now !== last) res.write(`event: order\ndata: ${now}\n\n`);
    last = now;
    await sleep(500);
  }
  res.end();
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const route = `${req.method} ${req.url!.split('?')[0]}`;
  if (route.startsWith('POST /api/auth/')) {
    const { email } = await body(req);
    if (route.endsWith('/login') && email?.startsWith('wrong')) return fail(res, 401, 'UNAUTHORIZED');
    if (route.endsWith('/signup') && email?.startsWith('taken')) return fail(res, 409, 'CONFLICT');
    signedIn = !route.endsWith('/logout');
    return json(res, 200, { ok: true });
  }
  if (!signedIn) return fail(res, 401, 'UNAUTHORIZED');

  const id = req.url!.split('/')[3];
  if (route === 'GET /api/me') return json(res, 200, { profile });
  if (route === 'PATCH /api/me') {
    const changes = await body(req);
    const known = ['dairy', 'gluten', 'soy', 'peanut', 'tree_nut', 'egg', 'shellfish', 'fish'];
    profile = {
      ...profile, ...changes,
      allergens: changes.allergens.filter((name: string) => known.includes(name)),
      unverified_allergens: changes.allergens.filter((name: string) => !known.includes(name)),
    };
    return json(res, 200, { profile });
  }
  if (route === 'GET /api/tokens') return json(res, 200, { tokens });
  if (route === 'POST /api/tokens') {
    const { label } = await body(req);
    const token = { id: newId('tok'), label, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 90 * 864e5).toISOString() };
    tokens = [token, ...tokens];
    return json(res, 201, { ...token, token: 'twg_mock-token-not-a-real-secret-0123456789' });
  }
  if (route.startsWith('DELETE /api/tokens/')) { tokens = tokens.filter((token) => token.id !== id); return json(res, 200, { ok: true }); }
  if (route === 'GET /api/cart') return json(res, 200, { cart: cart() });
  if (route === 'GET /api/orders') return json(res, 200, { orders: orders.map(refresh) });
  if (route.endsWith('/events')) {
    const order = orders.find((candidate) => candidate.id === id);
    return order ? orderEvents(req, res, order) : fail(res, 404, 'NOT_FOUND');
  }
  if (route === 'POST /api/chat') return chat(req, res);
  if (route === 'POST /api/chat/confirm') {
    const result = place((await body(req)).confirmation_id);
    return result ? json(res, 200, result) : fail(res, 409, 'CART_CHANGED');
  }
  return fail(res, 404, 'NOT_FOUND');
}

export function mockApi(): Plugin {
  return {
    name: 'mock-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.startsWith('/api/')) handle(req, res).catch(next);
        else next();
      });
    },
  };
}
