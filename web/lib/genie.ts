/**
 * Everything that knows about the chat stream is in this file: the request, the message
 * shape, how tool results are read, and which confirmation is still open.
 */
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, getToolName, isToolUIPart, type UIMessage } from 'ai';
import { useState } from 'react';
import type { z } from 'zod';
import type {
  CartOutput, MenuOutput, OrderOutput, PlaceOutput, PreviewOutput, SearchOutput,
} from '../../src/contract.js';
import { api } from './api.js';
import { errorCode, findErrorCode, type WebErrorCode } from './errors.js';

export type Preview = z.infer<typeof PreviewOutput>;

type ToolOutputs = {
  search_restaurants: z.infer<typeof SearchOutput>;
  get_menu: z.infer<typeof MenuOutput>;
  add_to_cart: z.infer<typeof CartOutput>;
  view_cart: z.infer<typeof CartOutput>;
  preview_order: Preview;
  place_order: z.infer<typeof PlaceOutput>;
  track_order: z.infer<typeof OrderOutput>;
  cancel_order: z.infer<typeof OrderOutput>;
};
type ToolName = keyof ToolOutputs;

/** One tool call. Checking `name` also tells TypeScript the type of `output`. */
export type ToolCall = {
  [Name in ToolName]: {
    id: string;
    name: Name;
    input: Record<string, unknown>;
    output?: ToolOutputs[Name]; // set once it has succeeded
    error?: WebErrorCode; // set once it has failed
  }
}[ToolName];

export type GenieMessage = UIMessage<{ conversation_id?: string; busy?: boolean }>;
export type MessagePart = GenieMessage['parts'][number];

const messageText = (message: GenieMessage | undefined) =>
  message?.parts.map((part) => (part.type === 'text' ? part.text : '')).join('') ?? '';

const conversationId = (messages: GenieMessage[]) =>
  messages.findLast((message) => message.metadata?.conversation_id)?.metadata?.conversation_id;

/** The server keeps the history, so only the new message is sent. */
const transport = new DefaultChatTransport<GenieMessage>({
  api: '/api/chat',
  prepareSendMessagesRequest: ({ messages }) => ({
    body: { conversation_id: conversationId(messages), message: messageText(messages.at(-1)) },
  }),
});

/** Turns a stream part into a ToolCall, or null if it is not one. */
export function readToolCall(part: MessagePart): ToolCall | null {
  if (!isToolUIPart(part)) return null;
  const call = { id: part.toolCallId, name: getToolName(part), input: part.input ?? {} };
  if (part.state === 'output-error') return { ...call, error: findErrorCode(part.errorText) } as ToolCall;
  if (part.state !== 'output-available') return call as ToolCall;

  // A broken rule (allergy, closed restaurant...) arrives as a normal output holding an error.
  const output = part.output as { error?: { code: string } };
  if (output.error) return { ...call, error: findErrorCode(output.error.code) } as ToolCall;
  return { ...call, output } as ToolCall;
}

/** Replays the tool calls to find what the page needs to know now. */
function readConversation(messages: GenieMessage[]) {
  let preview: Preview | null = null;
  let openConfirmationId: string | null = null; // only this card's button works
  let orderId: string | null = null;
  let finishedCalls = 0;

  for (const call of messages.flatMap((message) => message.parts).map(readToolCall)) {
    if (!call?.output) {
      if (call?.error) finishedCalls++;
      continue;
    }
    finishedCalls++;
    if (call.name === 'preview_order') {
      preview = call.output;
      openConfirmationId = call.output.confirmation_id;
    } else if (call.name === 'add_to_cart') {
      openConfirmationId = null; // the server cancels the id on any cart edit
    } else if (call.name === 'place_order') {
      openConfirmationId = call.output.confirmation_id ?? null;
      orderId = call.output.order?.id ?? orderId;
    } else if (call.name === 'track_order') {
      orderId = call.output.order.id;
    }
  }
  return { preview, openConfirmationId, orderId, finishedCalls };
}

export function useGenie() {
  const chat = useChat<GenieMessage>({ transport, throttle: 50 });
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<{ id: string; code: WebErrorCode } | null>(null);
  const streaming = chat.status === 'submitted' || chat.status === 'streaming';

  function send(text: string) {
    void chat.sendMessage({ text });
  }

  /** Places the order without the model, then shows the result as if place_order had been called. */
  async function confirm(confirmationId: string) {
    setConfirming(true);
    setConfirmError(null);
    try {
      const output = await api.confirm(conversationId(chat.messages), confirmationId);
      chat.setMessages((messages) => [...messages, {
        id: crypto.randomUUID(),
        role: 'assistant',
        parts: [{
          type: 'dynamic-tool', toolName: 'place_order', toolCallId: crypto.randomUUID(),
          state: 'output-available', input: { confirmation_id: confirmationId }, output,
        }],
      }]);
    } catch (err) {
      setConfirmError({ id: confirmationId, code: errorCode(err) });
    } finally {
      setConfirming(false);
    }
  }

  /** If tools have already run, repeating the message could add a dish twice, so ask to continue instead. */
  function retry() {
    const last = chat.messages.at(-1);
    const toolsRan = last?.role === 'assistant' && last.parts.some(isToolUIPart);
    if (toolsRan) send('Please continue.');
    else void chat.regenerate();
  }

  return {
    ...readConversation(chat.messages),
    messages: chat.messages,
    error: chat.error ? errorCode(chat.error) : null,
    /** Every model was rate limited. The server has already said so in the chat. */
    modelsBusy: !streaming && chat.messages.at(-1)?.metadata?.busy === true,
    busy: streaming || confirming,
    streaming,
    confirming,
    confirmError,
    send,
    confirm,
    retry,
    stop: chat.stop,
  };
}
export type Genie = ReturnType<typeof useGenie>;
