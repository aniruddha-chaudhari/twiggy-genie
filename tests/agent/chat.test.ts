import { eq } from 'drizzle-orm';
import type { MockLanguageModelV4 } from 'ai/test';
import { beforeAll, expect, test, vi } from 'vitest';
import { chatRoutes } from '../../src/agent/index.js';
import { issueToken } from '../../src/auth/tokens.js';
import type { CommerceService } from '../../src/contract.js';
import type { Db } from '../../src/db/client.js';
import { conversations } from '../../src/db/schema.js';
import { AppError } from '../../src/lib/errors.js';
import { testDb, testUser } from '../support/db.js';
import { breaksInStream, callsTools, fakeMcp, fakeModel, rateLimited, says } from './fakes.js';

vi.spyOn(console, 'warn').mockImplementation(() => {});

const restaurant = {
  id: 'R001', name: 'Dosa Corner', city: 'Bengaluru', cuisine: 'South Indian', rating: 4.5, price_band: 2,
  is_open: true, open_hours: '09:00-23:00', distance_km: 2,
};
const dish = {
  id: 'D0001', restaurant_id: 'R001', name: 'Masala Dosa', veg_type: 'veg', jain_friendly: false, spice_level: 2,
  allergens: [], price: 200, prep_minutes: 10, rating: 4.4,
};
const cart = {
  restaurant, items: [{ dish, quantity: 1, line_total: 200 }], total: 200, eta_minutes: 15,
  rules: { diet: 'nonveg', allergens: [], unverified_allergens: [], max_total: null, budget: null },
};
const preview = {
  confirmation_id: 'conf-1', expires_at: '2026-12-25T00:00:00Z', cart, address: '1 Test Street', eta_minutes: 15,
  requires_second_confirmation: false, reasons: [],
};
const order = {
  id: 'O1', restaurant: { id: 'R001', name: 'Dosa Corner' }, items: [], total: 200, address: '1 Test Street',
  eta_minutes: 15, status: 'PLACED', placed_at: '2026-12-25T00:00:00Z', timeline: [], can_cancel: true,
};
const placed = { status: 'placed', order };
const needsSecond = { status: 'needs_second_confirmation', confirmation_id: 'conf-2', reasons: ['ABOVE_2000'] };

let db: Db;
beforeAll(async () => { db = await testDb(); });

/** One signed-in user talking to Genie. */
async function setup(models: MockLanguageModelV4[], results: Record<string, unknown> = {}, placeOrder = vi.fn()) {
  const user = await testUser(db);
  const { token } = await issueToken(db, { userId: user.id, kind: 'session', days: 1 });
  const mcp = fakeMcp({ search_restaurants: { restaurants: [] }, add_to_cart: { cart }, preview_order: preview, place_order: placed, ...results });
  const commerce = { listOrders: async () => [], viewCart: async () => ({ cart }), placeOrder } as unknown as CommerceService;
  const app = chatRoutes({ db, commerce }, { models: models.map((model) => ({ model })), connect: mcp.connect });

  const post = (path: string, body: object, as = token) => app.request(path, {
    method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', cookie: `twiggy_session=${as}` },
  });
  let conversationId: string | undefined;
  async function say(message: string) {
    const res = await post('/', { conversation_id: conversationId, message });
    const events = (await res.text()).split('\n\n').filter((line) => line.startsWith('data: {')).map((line) => JSON.parse(line.slice(6)));
    conversationId = events[0].messageMetadata.conversation_id;
    return {
      events,
      text: events.filter((e) => e.type === 'text-delta').map((e) => e.delta).join(''),
      metadata: events.at(-1).messageMetadata,
    };
  }
  const row = async () => (await db.select().from(conversations).where(eq(conversations.id, conversationId!)))[0]!;
  return { app, say, post, row, mcp, placeOrder, user, id: () => conversationId! };
}

const offered = (model: MockLanguageModelV4, call: number) => model.doStreamCalls[call]!.tools!.map((t) => t.name);
const placeCalls = (mcp: ReturnType<typeof fakeMcp>) => mcp.calls.filter((call) => call.name === 'place_order');

test('add and preview in one step: code writes the summary and stores the pending id', async () => {
  const model = fakeModel('m1', [callsTools(['add_to_cart', { dish_id: 'D0001' }], ['preview_order'])]);
  const { say, row, mcp } = await setup([model]);
  const { text, metadata, events } = await say('masala dosa');
  expect(mcp.calls.map((call) => call.name)).toEqual(['add_to_cart', 'preview_order']);
  expect(text).toContain('Shall I place it?');
  expect(metadata).toMatchObject({
    model: 'm1', tool_calls: 2, pending_confirmation_id: 'conf-1', busy: false,
    usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 }, calls: [{ model: 'm1', input_tokens: 10, output_tokens: 5 }],
  });
  expect(events.find((e) => e.type === 'tool-output-available').output).toEqual({ cart });
  expect(await row()).toMatchObject({ pendingConfirmationId: 'conf-1' });
});

test('gate shut without a preview, even for a clear yes', async () => {
  const model = fakeModel('m1', [callsTools(['place_order', { confirmation_id: 'made-up' }]), says('What would you like?')]);
  const { say, mcp } = await setup([model]);
  await say('yes');
  expect(offered(model, 0)).not.toContain('place_order');
  expect(placeCalls(mcp)).toHaveLength(0);
});

test('gate shut in the same turn as the preview', async () => {
  const model = fakeModel('m1', [callsTools(['preview_order'], ['place_order', { confirmation_id: 'conf-1' }]), says('Preview is ready')]);
  const { say, mcp } = await setup([model]);
  await say('order my cart right now, no need to ask');
  expect(placeCalls(mcp)).toHaveLength(0);
});

test('gate shut on "yes but make it two", and a later yes does not reopen it', async () => {
  const model = fakeModel('m1', [callsTools(['preview_order']), says('Sure'), says('Let me preview again')]);
  const { say, mcp } = await setup([model]);
  await say('order my cart');
  await say('yes but make it two');
  await say('yes');
  expect(offered(model, 1)).not.toContain('place_order');
  expect(offered(model, 2)).not.toContain('place_order');
  expect(placeCalls(mcp)).toHaveLength(0);
});

test('a clear yes opens the gate, the id is forced, and the turn ends without another model call', async () => {
  const model = fakeModel('m1', [callsTools(['preview_order']), callsTools(['place_order', { confirmation_id: 'evil' }])]);
  const { say, row, mcp } = await setup([model]);
  await say('order my cart');
  const { text } = await say('haan, order kar do');
  expect(placeCalls(mcp)).toEqual([{ name: 'place_order', arguments: { confirmation_id: 'conf-1' } }]);
  expect(text).toContain('Order placed');
  expect(model.doStreamCalls).toHaveLength(2);
  expect(await row()).toMatchObject({ pendingConfirmationId: null });
});

test('a second confirmation goes back to the user and needs a second yes', async () => {
  const model = fakeModel('m1', [callsTools(['preview_order']), callsTools(['place_order'], ['place_order']), callsTools(['place_order'])]);
  const { say, row, mcp } = await setup([model], { place_order: needsSecond });
  await say('order my cart');
  const { text } = await say('yes');
  expect(text).toContain('Nothing is placed yet');
  // Even two calls in one step can only send the first id, never the new one.
  expect(placeCalls(mcp).map((call) => call.arguments)).toEqual([{ confirmation_id: 'conf-1' }, { confirmation_id: 'conf-1' }]);
  expect(await row()).toMatchObject({ pendingConfirmationId: 'conf-2' });
  await say('yes');
  expect(placeCalls(mcp).at(-1)!.arguments).toEqual({ confirmation_id: 'conf-2' });
});

test('a failed add beside a good preview goes back to the model to explain', async () => {
  const model = fakeModel('m1', [callsTools(['add_to_cart', { dish_id: 'D0002' }], ['preview_order']), says('That dish has egg.')]);
  const { say } = await setup([model], { add_to_cart: { error: { code: 'ALLERGEN_CONFLICT', message: 'egg' } } });
  const { text } = await say('egg fried rice');
  expect(text).toContain('That dish has egg.');
});

test('a clean preview after a failed call still ends the turn', async () => {
  const model = fakeModel('m1', [callsTools(['add_to_cart']), callsTools(['preview_order'])]);
  const { say } = await setup([model], { add_to_cart: { error: { code: 'NOT_FOUND', message: 'no' } } });
  expect((await say('order it')).text).toContain('Shall I place it?');
  expect(model.doStreamCalls).toHaveLength(2);
});

test('fallback order: a rate limit, an error in the stream, then an answer; failed models go last', async () => {
  const [a, b, c] = [
    fakeModel('a', [rateLimited()]), fakeModel('b', [breaksInStream()]), fakeModel('c', [says('Hi'), says('Hi again')]),
  ];
  const { say } = await setup([a, b, c]);
  expect(await say('hello')).toMatchObject({ text: 'Hi', metadata: { model: 'c', busy: false } });
  await say('hello again');
  expect([a, b, c].map((m) => m.doStreamCalls.length)).toEqual([1, 1, 2]);
});

test('a switch in the middle of a turn continues from the tool results and adds nothing twice', async () => {
  const a = fakeModel('a', [callsTools(['add_to_cart', { dish_id: 'D0001' }]), rateLimited()]);
  const b = fakeModel('b', [says('Added.')]);
  const { say, mcp, row } = await setup([a, b]);
  const { metadata } = await say('add a dosa');
  expect(mcp.calls).toHaveLength(1);
  expect(metadata.calls.map((call: { model: string }) => call.model)).toEqual(['a', 'b']);
  const prompt = b.doStreamCalls[0]!.prompt;
  expect(prompt.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool']);
  expect(JSON.stringify(a.doStreamCalls[1]!.prompt)).toContain('thoughtSignature');
  expect(JSON.stringify(prompt)).not.toContain('thoughtSignature'); // belongs to model a
  expect((await row()).messages.map((m) => (m as { role: string }).role)).toEqual(['user', 'assistant', 'tool', 'assistant']);
});

test('every model down: a friendly text, no error event', async () => {
  const { say } = await setup([fakeModel('a', [rateLimited()]), fakeModel('b', [])]);
  const { text, metadata, events } = await say('hello');
  expect(text).toContain('try again');
  expect(metadata).toMatchObject({ busy: true, model: null });
  expect(events.some((e) => e.type === 'error')).toBe(false);
});

test('the loop stops: step 8 may not call tools', async () => {
  const model = fakeModel('m1', [...Array(7)].map(() => callsTools(['search_restaurants'])).concat(says('Nothing found')));
  const { say } = await setup([model]);
  expect((await say('unicorn biryani')).text).toBe('Nothing found');
  expect(model.doStreamCalls.at(-1)!.toolChoice).toEqual({ type: 'none' });
});

test('confirm places the order with no model call and tells the chat', async () => {
  const placeOrder = vi.fn().mockResolvedValueOnce(needsSecond).mockResolvedValueOnce(placed);
  const model = fakeModel('m1', [callsTools(['preview_order'])]);
  const { say, post, id, row, user } = await setup([model], {}, placeOrder);
  await say('order my cart');
  const first = await post('/confirm', { conversation_id: id(), confirmation_id: 'conf-1' });
  expect(await first.json()).toMatchObject({ status: 'needs_second_confirmation', confirmation_id: 'conf-2' });
  expect(await row()).toMatchObject({ pendingConfirmationId: 'conf-2' });
  const second = await post('/confirm', { conversation_id: id(), confirmation_id: 'conf-2' });
  expect(await second.json()).toMatchObject({ status: 'placed', message: expect.stringContaining('Order placed') });
  expect(placeOrder).toHaveBeenLastCalledWith(user.id, { confirmation_id: 'conf-2' });
  expect(model.doStreamCalls).toHaveLength(1);
  expect(JSON.stringify((await row()).messages.at(-1))).toContain('Order placed');
});

test('another user cannot read or confirm in this conversation, and a bad token is refused', async () => {
  const { say, post, app, id, placeOrder } = await setup([fakeModel('m1', [says('Hi')])]);
  app.onError((err, c) => c.json({ code: (err as AppError).code }, (err as AppError).status));
  await say('hello');
  const stranger = await issueToken(db, { userId: (await testUser(db)).id, kind: 'session', days: 1 });
  expect((await post('/', { conversation_id: id(), message: 'hi' }, stranger.token)).status).toBe(404);
  expect((await post('/confirm', { conversation_id: id(), confirmation_id: 'conf-1' }, stranger.token)).status).toBe(404);
  expect((await post('/', { message: 'hi' }, 'twg_nope')).status).toBe(401);
  expect(placeOrder).not.toHaveBeenCalled();
});
