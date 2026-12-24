/** Reads one Genie reply. This is the only file that knows the chat stream format. */
import { parseJsonEventStream, uiMessageChunkSchema } from 'ai';

/** `ok` is false when the tool refused, for example with DIET_CONFLICT, or broke. */
export type ToolCall = { name: string; input: any; ok: boolean; output: any };
export type ModelCall = { model: string; input_tokens: number; output_tokens: number };
export type Reply = {
  text: string;
  tools: ToolCall[];
  conversationId?: string;
  /** The model that wrote the last reply. One message can use several, listed in `calls`. */
  model?: string;
  calls?: ModelCall[];
};

/** The server could not answer: rate limited, crashed or cut off. It says nothing about Genie's quality. */
export class Unavailable extends Error {}

/** `reply` is filled in as chunks arrive, so a caller still has the partial reply if the stream breaks. */
export async function readReply(res: Response, reply: Reply = { text: '', tools: [] }): Promise<Reply> {
  if (!res.body) throw new Unavailable('The chat reply had no body');
  const pending = new Map<string, ToolCall>();
  let finished = false;

  const chunks = parseJsonEventStream({ stream: res.body, schema: uiMessageChunkSchema }).getReader();
  for (;;) {
    const { done, value: parsed } = await chunks.read();
    if (done) break;
    if (!parsed.success) throw new Unavailable(`Unreadable chat stream: ${parsed.error.message}`);
    const chunk = parsed.value;
    switch (chunk.type) {
      case 'text-start': if (reply.text) reply.text += '\n'; break;
      case 'text-delta': reply.text += chunk.delta; break;
      case 'tool-input-available':
      case 'tool-input-error': {
        const call: ToolCall = { name: chunk.toolName, input: chunk.input, ok: false, output: null };
        pending.set(chunk.toolCallId, call);
        reply.tools.push(call);
        break;
      }
      case 'tool-output-available':
        Object.assign(pending.get(chunk.toolCallId) ?? {}, { ok: !(chunk.output as any)?.error, output: chunk.output });
        break;
      case 'tool-output-error':
        Object.assign(pending.get(chunk.toolCallId) ?? {}, { ok: false, output: chunk.errorText });
        break;
      case 'error': throw new Unavailable(chunk.errorText);
      case 'abort': throw new Unavailable('The reply was aborted');
      case 'start':
      case 'message-metadata':
      case 'finish': {
        const meta = (chunk.messageMetadata ?? {}) as Record<string, any>;
        reply.conversationId = meta.conversation_id ?? reply.conversationId;
        reply.model = meta.model ?? reply.model;
        reply.calls = meta.calls ?? reply.calls;
        if (meta.busy) throw new Unavailable('Genie was busy: every model failed or was rate limited');
        if (chunk.type === 'finish') finished = true;
        break;
      }
    }
  }
  if (!finished) throw new Unavailable('The chat stream ended early');
  return reply;
}
