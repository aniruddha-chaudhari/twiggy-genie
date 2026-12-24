import { expect, test } from 'vitest';
import { genieTools, type McpConnection } from '../../src/agent/tools.js';

test('the price limit the user stated is sent with every add, even if the model forgets or raises it', async () => {
  const sent: unknown[] = [];
  const mcp: McpConnection = {
    listTools: async () => ({ tools: ['add_to_cart', 'view_cart'].map((name) => ({ name, inputSchema: { type: 'object' as const } })) }),
    callTool: async (args) => { sent.push(args.arguments); return { content: [], structuredContent: {} }; },
    close: async () => {},
  };
  const tools = await genieTools(mcp, { approvedConfirmationId: null, priceLimit: 150, budget: null }, () => {});
  const run = (name: string, input: object) => tools[name]!.execute!(input, { toolCallId: '1', messages: [] } as never);
  await run('add_to_cart', { dish_id: 'D1' });
  await run('add_to_cart', { dish_id: 'D1', max_total: 999 });
  await run('view_cart', {});
  expect(sent).toEqual([{ dish_id: 'D1', max_total: 150 }, { dish_id: 'D1', max_total: 150 }, {}]);
});

test('the profile budget is not sent as a strict limit, but another limit from the model is kept', async () => {
  const sent: unknown[] = [];
  const mcp: McpConnection = {
    listTools: async () => ({ tools: [{ name: 'add_to_cart', inputSchema: { type: 'object' as const } }] }),
    callTool: async (args) => { sent.push(args.arguments?.max_total); return { content: [], structuredContent: {} }; },
    close: async () => {},
  };
  const tools = await genieTools(mcp, { approvedConfirmationId: null, priceLimit: null, budget: 400 }, () => {});
  for (const max_total of [400, 250]) await tools.add_to_cart!.execute!({ dish_id: 'D1', max_total }, { toolCallId: '1', messages: [] } as never);
  expect(sent).toEqual([undefined, 250]);
});
