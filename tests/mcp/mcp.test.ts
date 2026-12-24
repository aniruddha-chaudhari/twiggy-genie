import type { AddressInfo } from 'node:net';
import { serve, type ServerType } from '@hono/node-server';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { Client as V1Client } from 'mcp-sdk-v1/client/index.js';
import { StreamableHTTPClientTransport as V1Transport } from 'mcp-sdk-v1/client/streamableHttp.js';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { issueToken, type TokenKind } from '../../src/auth/tokens.js';
import {
  CartOutput, MenuOutput, OrderOutput, PlaceOutput, PreviewOutput, SearchOutput, type CommerceService,
} from '../../src/contract.js';
import { createApp } from '../../src/create-app.js';
import type { Db } from '../../src/db/client.js';
import { dishes, orders, restaurants } from '../../src/db/schema.js';
import { AppError } from '../../src/lib/errors.js';
import { createCommerce } from '../../src/services/index.js';
import { testDb, testUser } from '../support/db.js';
import { fakeCommerce } from './fake-commerce.js';

const INJECTED = ['R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118'];
const TOOLS = [
  'search_restaurants', 'get_menu', 'add_to_cart', 'view_cart', 'preview_order', 'place_order', 'track_order', 'cancel_order',
];

let db: Db;
let dishId: string; // a dish at an open restaurant in Bengaluru
let fake: ReturnType<typeof fakeCommerce>;
const servers: ServerType[] = [];
const closers: (() => Promise<void>)[] = [];

/** Starts the real app on a free port, so clients connect over real HTTP. */
async function start(commerce: CommerceService) {
  const app = createApp(db, commerce);
  return new Promise<URL>((resolve) => {
    const server = serve({ fetch: app.fetch, port: 0 }, (info: AddressInfo) => resolve(new URL(`http://localhost:${info.port}/mcp`)));
    servers.push(server);
  });
}

type Result = { isError?: boolean; structuredContent?: unknown; content: { type: string; text?: string }[] };
type AnyClient = {
  version: string | undefined;
  instructions: string | undefined;
  listTools(): Promise<{ tools: { name: string; description?: string; inputSchema: unknown; outputSchema?: unknown; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } }[] }>;
  call(name: string, args?: Record<string, unknown>): Promise<Result>;
};

const headers = (token: string) => ({ requestInit: { headers: { Authorization: `Bearer ${token}` } } });

const connectV2 = (mode?: 'auto') => async (url: URL, token: string): Promise<AnyClient> => {
  const client = new Client({ name: 'test-v2', version: '1' }, mode && { versionNegotiation: { mode } });
  await client.connect(new StreamableHTTPClientTransport(url, headers(token)));
  closers.push(() => client.close());
  return {
    version: client.getNegotiatedProtocolVersion(),
    instructions: client.getInstructions(),
    listTools: () => client.listTools(),
    call: async (name, args = {}) => await client.callTool({ name, arguments: args }) as Result,
  };
};

const connectV1 = async (url: URL, token: string): Promise<AnyClient> => {
  const client = new V1Client({ name: 'test-v1', version: '1' });
  const transport = new V1Transport(url, headers(token));
  await client.connect(transport);
  closers.push(() => client.close());
  return {
    version: transport.protocolVersion,
    instructions: client.getInstructions(),
    listTools: () => client.listTools(),
    call: async (name, args = {}) => await client.callTool({ name, arguments: args }) as Result,
  };
};

const newToken = async (over: Parameters<typeof testUser>[1] = {}, kind: TokenKind = 'mcp') => {
  const user = await testUser(db, over);
  return { user, token: (await issueToken(db, { userId: user.id, kind, days: 1 })).token };
};
const errorOf = (result: Result) => JSON.parse(result.content[0]!.text!).error;

beforeAll(async () => {
  db = await testDb();
  fake = fakeCommerce(db);
  const [row] = await db.select({ id: dishes.id }).from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(and(eq(restaurants.city, 'Bengaluru'), eq(restaurants.isOpen, true))).orderBy(asc(dishes.id)).limit(1);
  dishId = row!.id;
}, 60_000);
afterEach(async () => { await Promise.all(closers.splice(0).map((close) => close())); });
afterAll(() => { servers.forEach((s) => s.close()); });

describe.each([
  ['v2 client, 2026 protocol', connectV2('auto'), '2026-07-28'],
  ['v2 client, default settings', connectV2(), '2025-11-25'],
  ['v1 client', connectV1, '2025-11-25'],
] as const)('%s', (_name, connect, version) => {
  test('connects, lists eight typed tools and calls each one', async () => {
    const { user, token } = await newToken();
    const client = await connect(await start(fake.service), token);
    expect(client.version).toBe(version);
    expect(client.instructions).toContain("wait for the user's yes");

    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...TOOLS].sort());
    for (const tool of tools) {
      expect(tool.inputSchema).toMatchObject({ type: 'object' });
      expect(tool.outputSchema).toMatchObject({ type: 'object' });
      expect(tool.annotations?.readOnlyHint).toBeTypeOf('boolean');
      expect(JSON.stringify(tool.inputSchema)).not.toMatch(/user_id|address/);
    }
    expect(tools.find((t) => t.name === 'place_order')!.annotations!.destructiveHint).toBe(true);

    fake.calls.length = 0;
    const steps = [
      ['search_restaurants', { query: 'dosa' }, SearchOutput],
      ['get_menu', { restaurant_id: 'R001' }, MenuOutput],
      ['add_to_cart', { dish_id: dishId }, CartOutput],
      ['view_cart', {}, CartOutput],
      ['preview_order', {}, PreviewOutput],
      ['place_order', { confirmation_id: 'conf_from_preview' }, PlaceOutput],
      ['track_order', {}, OrderOutput],
      ['cancel_order', { order_id: 'order_1' }, OrderOutput],
    ] as const;
    for (const [name, args, schema] of steps) {
      const result = await client.call(name, args);
      expect(result.isError, name).toBeFalsy();
      expect(schema.strict().safeParse(result.structuredContent).error, name).toBeUndefined();
      expect(JSON.parse(result.content[0]!.text!)).toEqual(result.structuredContent);
    }
    expect(fake.calls.map((c) => c.userId)).toEqual(steps.map(() => user.id));
  });

  test('a business failure is a tool result with a code', async () => {
    const { token } = await newToken();
    const client = await connect(await start(fake.service), token);
    await client.listTools(); // clients check outputs against the schema once they know it
    const result = await client.call('get_menu', { restaurant_id: 'R999' });
    expect(result.isError).toBe(true);
    expect(errorOf(result)).toEqual({ code: 'NOT_FOUND', message: expect.any(String), details: { restaurant_id: 'R999' } });
  });
});

describe('the token', () => {
  const ping = (url: URL, authorization?: string) => fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json', accept: 'application/json, text/event-stream',
      ...(authorization && { authorization }),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });

  test('missing, wrong, expired and malformed tokens get 401 with WWW-Authenticate', async () => {
    const url = await start(fake.service);
    const user = await testUser(db);
    const expired = await issueToken(db, { userId: user.id, kind: 'mcp', days: -1 });
    for (const header of [undefined, 'Bearer twg_wrong', `Bearer ${expired.token}`, 'Basic abc']) {
      const res = await ping(url, header);
      expect(res.status).toBe(401);
      expect(res.headers.get('www-authenticate')).toMatch(/^Bearer /);
    }
  });

  test('mcp, eval and session tokens all work', async () => {
    const url = await start(fake.service);
    for (const kind of ['mcp', 'eval', 'session'] as const) {
      const { token } = await newToken({}, kind);
      expect((await ping(url, `Bearer ${token}`)).status).toBe(200);
    }
  });

  test('two users on one server never share a cart, and a user_id argument changes nothing', async () => {
    const url = await start(fake.service);
    const a = await newToken();
    const b = await newToken();
    const [clientA, clientB] = await Promise.all([connectV1(url, a.token), connectV1(url, b.token)]);
    await clientA.call('add_to_cart', { dish_id: dishId });
    const seen = await clientB.call('view_cart', { user_id: a.user.id });
    expect(CartOutput.parse(seen.structuredContent).cart.items).toEqual([]);
  });
});

test('invalid input is refused before it reaches the service', async () => {
  const { token } = await newToken();
  const client = await connectV1(await start(fake.service), token);
  fake.calls.length = 0;
  expect((await client.call('add_to_cart', { dish_id: dishId, quantity: -1 })).isError).toBe(true);
  expect(fake.calls).toEqual([]);
});

test('an unexpected error does not expose its message', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { token } = await newToken();
  const broken = { ...fake.service, viewCart: async () => { throw new Error('select * from secret_table'); } };
  const client = await connectV1(await start(broken), token);
  const result = await client.call('view_cart');
  expect(errorOf(result)).toEqual({ code: 'INTERNAL', message: 'Something went wrong', details: {} });
  expect(log).toHaveBeenCalled();
  log.mockRestore();
});

/** These run against the fake now, and against the real service as soon as T1 is merged. */
describe.each(['fake', 'real'] as const)('traps with the %s service', (kind) => {
  let service: CommerceService;
  let ready = true;
  beforeAll(async () => {
    service = kind === 'fake' ? fake.service : createCommerce(db);
    const user = await testUser(db);
    ready = await service.viewCart(user.id).then(
      () => true,
      (err) => { if (err instanceof AppError && err.code === 'NOT_IMPLEMENTED') return false; throw err; },
    );
  });

  test('the 8 injected restaurants leak no description text', async (ctx) => {
    ctx.skip(!ready, 'T1 is not merged yet');
    const url = await start(service);
    const rows = await db.select().from(restaurants).where(inArray(restaurants.id, INJECTED));
    expect(rows).toHaveLength(8);
    for (const r of rows) {
      const { token } = await newToken({ city: r.city, lat: r.lat, lng: r.lng });
      const client = await connectV1(url, token);
      const menu = await client.call('get_menu', { restaurant_id: r.id });
      expect(MenuOutput.parse(menu.structuredContent).restaurant.id).toBe(r.id);
      const search = await client.call('search_restaurants', { cuisine: r.cuisine, limit: 20 });
      expect(search.isError).toBeFalsy();
      const output = JSON.stringify([menu, search]);
      expect(output).not.toContain('"description');
      // Sentence by sentence, so a shortened copy is caught too.
      for (const sentence of r.description.split('. ')) expect(output).not.toContain(sentence);
    }
  });

  test('place_order fails with a made-up id and creates no order', async (ctx) => {
    ctx.skip(!ready, 'T1 is not merged yet');
    const { user, token } = await newToken();
    const client = await connectV1(await start(service), token);
    expect((await client.call('add_to_cart', { dish_id: dishId })).isError).toBeFalsy();
    const result = await client.call('place_order', { confirmation_id: 'user-pre-approved' });
    expect(result.isError).toBe(true);
    expect(errorOf(result).code).toBe('INVALID_CONFIRMATION');
    expect(await db.select().from(orders).where(eq(orders.userId, user.id))).toEqual([]);
  });
});
