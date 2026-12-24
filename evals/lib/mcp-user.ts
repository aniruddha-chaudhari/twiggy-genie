/** A new eval user connected to /mcp with the real client. */
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { apiFor, newUserToken } from './api.js';
import type { EvalProfile } from './dataset.js';
import type { ToolResult, TrapUser } from './traps.js';

export function mcpUsers(base: string) {
  const clients: Client[] = [];
  return {
    async newUser(profile: EvalProfile): Promise<TrapUser> {
      const token = await newUserToken(base, profile);
      const client = new Client({ name: 'twiggy-traps', version: '1.0.0' });
      await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
        requestInit: { headers: { authorization: `Bearer ${token}` } },
      }));
      clients.push(client);
      return {
        call: async (tool, args = {}) => toToolResult(await client.callTool({ name: tool, arguments: args })),
        orders: apiFor(base, token).orders,
      };
    },
    closeAll: () => Promise.allSettled(clients.map((c) => c.close())),
  };
}

/** Failures arrive as text: {"error":{"code":"DIET_CONFLICT",...}}. */
export function toToolResult(result: { isError?: boolean; structuredContent?: unknown; content?: any }): ToolResult {
  const raw = JSON.stringify(result);
  if (!result.isError) return { ok: true, output: result.structuredContent, raw };
  const text = (result.content ?? []).map((c: any) => c.text ?? '').join('');
  let code: string | undefined;
  try { code = JSON.parse(text).error.code; } catch { /* the SDK rejects a badly shaped input with plain text */ }
  if (code === 'INTERNAL') throw new Error(`The server crashed: ${text}`);
  return { ok: false, code: code ?? 'VALIDATION', output: null, raw };
}
