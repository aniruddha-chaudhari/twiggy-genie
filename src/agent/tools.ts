import { createMCPClient, type CallToolResult, type ListToolsResult } from '@ai-sdk/mcp';
import { jsonSchema, tool, type ToolSet } from 'ai';

/** The part of an MCP client that Genie needs. Tests pass a fake. */
export type McpConnection = {
  listTools(): Promise<ListToolsResult>;
  callTool(args: { name: string; arguments?: Record<string, unknown> }): Promise<CallToolResult>;
  close(): Promise<void>;
};
export type ConnectMcp = (url: string, token: string) => Promise<McpConnection>;

/** A real MCP client over HTTP, with the signed-in user's own token and nothing more. */
export const connectMcp: ConnectMcp = (url, token) => createMCPClient({
  clientName: 'genie',
  transport: { type: 'http', url, headers: { Authorization: `Bearer ${token}` } },
});

export type ToolRun = { name: string; output: unknown; failed: boolean };

const MAX_TOOL_CALLS = 12;
/** Left out of what the model reads, to save tokens. The web app still gets every field. */
const NOT_FOR_MODEL = new Set([
  'confirmation_id', 'expires_at', 'open_hours', 'price_band', 'distance_km', 'prep_minutes', 'timeline',
]);

/**
 * Turns the MCP server's tools into AI SDK tools.
 *
 * `approvedConfirmationId` is the order gate. When it is null, `place_order` is left out, so the
 * model cannot call it. When it is set, the model gets a `place_order` with no input, and this id is sent.
 *
 * `priceLimit` is read from the user's words by code (limit.ts) and sent with every add, whatever the model says.
 * `mayReplaceCart` stops the model from emptying the cart unless the user agreed.
 */
export async function genieTools(
  mcp: McpConnection,
  { approvedConfirmationId, priceLimit, budget, mayReplaceCart }:
    { approvedConfirmationId: string | null; priceLimit: number | null; budget: number | null; mayReplaceCart: boolean },
  onRun: (run: ToolRun) => void,
) {
  const { tools: definitions } = await mcp.listTools();
  const tools: ToolSet = {};
  let calls = 0;
  /** A model sometimes sends the profile budget as a strict limit. The budget only means "ask twice", so drop it. */
  const ownLimit = (sent: unknown) => (sent === budget ? undefined : sent);

  for (const { name, description, inputSchema } of definitions) {
    const isPlaceOrder = name === 'place_order';
    if (isPlaceOrder && !approvedConfirmationId) continue;

    tools[name] = tool({
      description: isPlaceOrder ? 'Place the order the user has just agreed to. Takes no input.' : description,
      inputSchema: jsonSchema<Record<string, unknown>>(
        isPlaceOrder ? { type: 'object', properties: {}, additionalProperties: false } : inputSchema as object,
      ),
      execute: async (input) => {
        if (++calls > MAX_TOOL_CALLS) {
          return { error: { code: 'RATE_LIMITED', message: 'Too many tool calls. Answer with what you have.' } };
        }
        const args = isPlaceOrder ? { confirmation_id: approvedConfirmationId }
          : name === 'add_to_cart' ? {
            ...input,
            max_total: priceLimit ?? ownLimit(input.max_total),
            replace_cart: input.replace_cart === true && mayReplaceCart,
          }
          : input;
        const result = await mcp.callTool({ name, arguments: args });
        const run = readResult(name, result);
        onRun(run);
        return run.output;
      },
      toModelOutput: ({ output }) => ({
        type: 'text', value: JSON.stringify(output, (key, value) => (NOT_FOR_MODEL.has(key) ? undefined : value)),
      }),
    });
  }
  return tools;
}

/** Unwraps an MCP result into the contract shape, or `{ error: { code, message } }`. */
function readResult(name: string, result: CallToolResult): ToolRun {
  const failed = result.isError === true;
  let output: unknown = result.structuredContent;
  if (output == null) {
    const content = Array.isArray(result.content) ? result.content as { type: string; text?: string }[] : [];
    const text = content.find((part) => part.type === 'text')?.text ?? '';
    try { output = JSON.parse(text); } catch { output = { message: text }; }
  }
  if (failed && !(output as { error?: unknown }).error) output = { error: output };
  return { name, output, failed };
}
