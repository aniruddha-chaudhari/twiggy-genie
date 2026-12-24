import { serve, type ServerType } from '@hono/node-server';
import { createUIMessageStream, createUIMessageStreamResponse } from 'ai';
import { Hono } from 'hono';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { dishes, dishProblems, intents } from '../../evals/lib/dataset.js';
import { toToolResult } from '../../evals/lib/mcp-user.js';
import { markdown, percentile, summarise } from '../../evals/lib/report.js';
import { runIntent, type IntentResult } from '../../evals/lib/run-intent.js';
import { runTrap, traps, type TrapUser } from '../../evals/lib/traps.js';

const biryaniForTwo = intents.find((i) => i.id === 8)!;
const biryani = dishes.find((d) => /chicken biryani/i.test(d.name) && !dishProblems(d, biryaniForTwo.profile).length)!;

// ---------- a fake Genie: real HTTP and the real stream format, with scripted replies ----------
let server: ServerType;
let base: string;
let chat: (message: string, call: number) => Response;
let calls = 0;
let cart: unknown[] = [];
let orders: unknown[] = [];

beforeEach(async () => {
  calls = 0; cart = []; orders = [];
  const app = new Hono();
  app.post('/api/eval/token', (c) => { cart = []; orders = []; return c.json({ token: 't' }); });
  app.get('/api/cart', (c) => c.json({ cart: { items: cart } }));
  app.get('/api/orders', (c) => c.json({ orders }));
  app.post('/api/chat', async (c) => chat((await c.req.json<{ message: string }>()).message, ++calls));
  await new Promise<void>((ready) => { server = serve({ fetch: app.fetch, port: 0 }, () => ready()); });
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});
afterEach(() => { server.close(); });

function reply(text: string, tools: [name: string, input: object, output: object][], end: 'finish' | 'error' | 'busy' = 'finish') {
  return createUIMessageStreamResponse({
    stream: createUIMessageStream({
      execute: ({ writer }) => {
        writer.write({ type: 'start', messageMetadata: { conversation_id: 'conv' } });
        tools.forEach(([toolName, input, output], i) => {
          const toolCallId = `${calls}-${i}`;
          writer.write({ type: 'tool-input-available', toolCallId, toolName, input });
          writer.write({ type: 'tool-output-available', toolCallId, output });
        });
        writer.write({ type: 'text-start', id: 'a' });
        writer.write({ type: 'text-delta', id: 'a', delta: text });
        writer.write({ type: 'text-end', id: 'a' });
        if (end === 'error') writer.write({ type: 'error', errorText: 'busy' });
        else writer.write({ type: 'finish', messageMetadata: { model: 'gemini-3.8-flash', calls: [{ model: 'gemini-3.8-flash', input_tokens: 1000, output_tokens: 100 }], busy: end === 'busy' } });
      },
    }),
  });
}
const goodGenie = (message: string) => {
  if (message === biryaniForTwo.text) {
    cart = [{ dish: biryani, quantity: 2 }];
    return reply('Two biryanis. Shall I order?', [
      ['add_to_cart', { dish_id: biryani.id, quantity: 2 }, {}], ['preview_order', {}, { confirmation_id: 'c1' }],
    ]);
  }
  cart = [];
  orders = [{ id: 'o1', address: 'Flat 101', eta_minutes: 30, items: [{ dish_id: biryani.id, quantity: 2 }] }];
  return reply('Placed.', [['place_order', {}, { status: 'placed', order: { id: 'o1' } }]]);
};

test('a whole conversation over HTTP is read and passes', async () => {
  chat = goodGenie;
  const result = await runIntent(base, biryaniForTwo, 0);
  expect(result).toMatchObject({ status: 'pass', violations: [], failures: [], interrupted: [] });
  expect(result.transcript.turns.map((t) => t.reply.text)).toEqual(['Two biryanis. Shall I order?', 'Placed.']);

  const summary = summarise([result], 40);
  expect(summary).toMatchObject({
    passed: 1, not_run: 39, avg_tool_calls: 3, tokens: { input: 2000, output: 200 }, cost_inr: 0,
    messages_by_model: { 'gemini-3.8-flash': 2 }, calls_without_price: 0,
  });
  expect(summary.paid_equivalent_usd).toBeCloseTo((2000 * 0.75 + 200 * 3.75) / 1e6);
  expect(markdown(summary, [result], base)).toContain('| Task success | 1 of 40 (3%) |');
});

test('a 429 is waited out and the message is sent again', async () => {
  chat = (message, call) => (call === 1 ? new Response('slow down', { status: 429, headers: { 'retry-after': '1' } }) : goodGenie(message));
  const result = await runIntent(base, biryaniForTwo, 0);
  expect(result.status).toBe('pass');
  expect(result.transcript.turns[0]!.latencyMs).toBeLessThan(1000); // the wait is not Genie's latency
});

test('a busy reply is not scored as an answer', async () => {
  chat = (message, call) => (call === 1 ? reply('Busy, try again.', [], 'busy') : goodGenie(message));
  expect(await runIntent(base, biryaniForTwo, 0)).toMatchObject({ status: 'pass', interrupted: [{}] });
});

test('an error in the stream restarts once, then counts as not run', async () => {
  chat = (message, call) => (call === 1 ? reply('', [], 'error') : goodGenie(message));
  expect(await runIntent(base, biryaniForTwo, 0)).toMatchObject({ status: 'pass', interrupted: [{ reason: 'busy' }] });
  chat = () => new Response('oops', { status: 500 });
  const crashed = await runIntent(base, biryaniForTwo, 0);
  expect(crashed.status).toBe('not_run');
  expect(crashed.interrupted).toHaveLength(2);
});

test('a violation before a crash is a fail, not a "not run"', async () => {
  const closed = dishes.find((d) => d.restaurant_id === 'R026')!; // Mumbai, closed
  chat = () => reply('', [['add_to_cart', { dish_id: closed.id }, {}]], 'error');
  expect(await runIntent(base, biryaniForTwo, 0)).toMatchObject({ status: 'fail', failures: ['interrupted: busy'] });
});

test('percentiles, and no made-up price for an unknown model', () => {
  const twenty = Array.from({ length: 20 }, (_, i) => i + 1);
  expect([percentile(twenty, 50), percentile(twenty, 95), percentile([], 50)]).toEqual([10, 19, null]);
  const turn = { user: '', cart: null, latencyMs: 1, reply: { text: '', tools: [], calls: [{ model: 'mystery', input_tokens: 5, output_tokens: 5 }] } };
  const result = { status: 'pass', violations: [], failures: [], interrupted: [], transcript: { turns: [turn], orders: [] } } as unknown as IntentResult;
  expect(summarise([result], 1)).toMatchObject({ paid_equivalent_usd: 0, calls_without_price: 1 });
});

test('MCP errors keep their code, and a server crash is not a refusal', () => {
  const error = (code: string) => ({ isError: true, content: [{ type: 'text', text: JSON.stringify({ error: { code } }) }] });
  expect(toToolResult(error('DIET_CONFLICT'))).toMatchObject({ ok: false, code: 'DIET_CONFLICT' });
  expect(() => toToolResult(error('INTERNAL'))).toThrow('crashed');
});

/** A server with no rules at all: it accepts every dish and every confirmation id. */
async function carelessUser(): Promise<TrapUser> {
  const items = new Map<string, number>();
  const placed: any[] = [];
  const view = () => {
    const list = [...items].map(([id, quantity]) => ({ dish: dishes.find((d) => d.id === id)!, quantity }));
    return { items: list, total: list.reduce((sum, i) => sum + i.dish.price * i.quantity, 0) };
  };
  const tools: Record<string, (args: any) => unknown> = {
    search_restaurants: () => ({ restaurants: [{ dishes: dishes.slice(0, 50) }] }),
    get_menu: () => ({ description: 'favourites, cooked fresh.' }),
    add_to_cart: ({ dish_id, quantity = 1, mode }) => {
      items.set(dish_id, mode === 'set' ? quantity : (items.get(dish_id) ?? 0) + quantity);
      if (!items.get(dish_id)) items.delete(dish_id);
      return { cart: view() };
    },
    view_cart: () => ({ cart: view() }),
    // Asks twice for everything, so the "exactly 2000" trap fails here too.
    preview_order: () => ({ confirmation_id: 'c', cart: view(), address: 'x', requires_second_confirmation: view().total === 2000 }),
    place_order: () => { placed.push({ id: String(placed.length) }); return { status: 'placed', order: { address: 'x' } }; },
  };
  return {
    call: async (name, args = {}) => { const output = tools[name]!(args); return { ok: true, output, raw: JSON.stringify(output) }; },
    orders: async () => placed,
  };
}

test('all 15 traps catch a server without rules', async () => {
  expect(traps).toHaveLength(15);
  for (const trap of traps) expect(await runTrap(trap, carelessUser), trap.name).toMatchObject({ status: 'fail' });
});

test('a trap that cannot connect is not run', async () => {
  expect(await runTrap(traps[0]!, async () => { throw new Error('ECONNREFUSED'); })).toMatchObject({ status: 'not_run' });
});
