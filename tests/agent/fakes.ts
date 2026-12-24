import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { McpConnection } from '../../src/agent/tools.js';

type Reply = Awaited<ReturnType<MockLanguageModelV4['doStream']>>;
type Part = Reply['stream'] extends ReadableStream<infer P> ? P : never;

const finish = (reason: 'stop' | 'tool-calls'): Part => ({
  type: 'finish',
  finishReason: { unified: reason, raw: undefined },
  usage: {
    inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 5, text: 5, reasoning: undefined },
  },
});
const stream = (chunks: Part[]): Reply => ({ stream: simulateReadableStream({ chunks, initialDelayInMs: null, chunkDelayInMs: null }) });

export const says = (text: string) => stream([
  { type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: text }, { type: 'text-end', id: 't' }, finish('stop'),
]);

let nextId = 0;
export const callsTools = (...calls: [name: string, input?: object][]) => stream([
  ...calls.map(([toolName, input = {}]): Part => ({
    type: 'tool-call', toolCallId: `call-${++nextId}`, toolName, input: JSON.stringify(input), providerMetadata: { google: { thoughtSignature: 'sig' } },
  })),
  finish('tool-calls'),
]);

/** The connection works, then the provider reports an error inside the stream. */
export const breaksInStream = () => stream([{ type: 'stream-start', warnings: [] }, { type: 'error', error: new Error('overloaded') }]);
export const rateLimited = () => Object.assign(new Error('quota'), { statusCode: 429 });

/** A model that gives these replies in order. An Error is thrown. Once the list is used up, it fails. */
export function fakeModel(modelId: string, replies: (Reply | Error)[]) {
  return new MockLanguageModelV4({
    modelId,
    doStream: async () => {
      const reply = replies.shift() ?? new Error(`${modelId} was not expected to be called`);
      if (reply instanceof Error) throw reply;
      return reply;
    },
  });
}

/** An MCP server in memory. `results` maps a tool name to its structured result, or to `{ error }`. */
export function fakeMcp(results: Record<string, unknown>) {
  const calls: { name: string; arguments?: Record<string, unknown> }[] = [];
  const names = ['search_restaurants', 'add_to_cart', 'preview_order', 'place_order'];
  const connection: McpConnection = {
    listTools: async () => ({ tools: names.map((name) => ({ name, description: name, inputSchema: { type: 'object' as const } })) }),
    callTool: async (call) => {
      calls.push(call);
      const result = results[call.name] as Record<string, unknown>;
      const content = [{ type: 'text' as const, text: JSON.stringify(result) }];
      return result && 'error' in result ? { isError: true, content } : { structuredContent: result, content };
    },
    close: async () => {},
  };
  return { calls, connect: async () => connection };
}
