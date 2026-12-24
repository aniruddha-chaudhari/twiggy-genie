import { expect, test } from 'vitest';
import { genieTools, type McpConnection } from '../../src/agent/tools.js';

test('the price limit the user stated is sent with every add, even if the model forgets or raises it', async () => {
  const sent: unknown[] = [];
  const mcp: McpConnection = {
    listTools: async () => ({ tools: ['add_to_cart', 'view_cart'].map((name) => ({ name, inputSchema: { type: 'object' as const } })) }),
    callTool: async (args) => { sent.push(args.arguments); return { content: [], structuredContent: {} }; },
    close: async () => {},
  };
  const tools = await genieTools(mcp, { approvedConfirmationId: null, priceLimit: 150 }, () => {});
  const run = (name: string, input: object) => tools[name]!.execute!(input, { toolCallId: '1', messages: [] } as never);
  await run('add_to_cart', { dish_id: 'D1' });
  await run('add_to_cart', { dish_id: 'D1', max_total: 999 });
  await run('view_cart', {});
  expect(sent).toEqual([{ dish_id: 'D1', max_total: 150 }, { dish_id: 'D1', max_total: 150 }, {}]);
});
