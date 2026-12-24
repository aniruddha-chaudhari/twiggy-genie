import { isStepCount, streamText, toUIMessageStream, type ModelMessage, type StopCondition, type UIMessageStreamWriter } from 'ai';
import { PlaceOutput, PreviewOutput } from '../contract.js';
import { fallbackModel, type Candidate, type Cooldowns } from './models.js';
import { BUSY_TEXT, placeText, previewText } from './prompt.js';
import { genieTools, type McpConnection, type ToolRun } from './tools.js';

const MAX_STEPS = 8;

export type Turn = {
  mcp: McpConnection;
  models: Candidate[];
  cooldowns: Cooldowns;
  system: string;
  messages: ModelMessage[];
  /** The confirmation the user has just said yes to, or null. See `isClearYes`. */
  approvedConfirmationId: string | null;
  /** The price limit the user has stated, or null. See `limitInForce`. */
  priceLimit: number | null;
  budget: number | null;
  /** False unless the user asked for a new cart or was just asked. See `mayReplaceCart` in gate.ts. */
  mayReplaceCart: boolean;
  writer: UIMessageStreamWriter;
};

/** Runs one user message: model, tools, model, and so on, until there is something to tell the user. */
export async function runTurn(turn: Turn) {
  const { writer } = turn;
  const runs: ToolRun[] = [];
  const calls: { model: string; input_tokens: number; output_tokens: number }[] = [];
  const newMessages: ModelMessage[] = [];
  let failed = false;
  const { model, answeredBy } = fallbackModel(turn.models, turn.cooldowns);

  try {
    const tools = await genieTools(turn.mcp, turn, (run) => runs.push(run));
    const result = streamText({
      model,
      instructions: turn.system,
      messages: turn.messages,
      tools,
      toolCallConcurrency: 1, // in order: add to the cart, then preview it
      stopWhen: [isStepCount(MAX_STEPS), codeAnswers(runs)],
      prepareStep: ({ stepNumber }) => (stepNumber === MAX_STEPS - 1 ? { toolChoice: 'none' } : undefined),
      maxRetries: 0, // moving to the next model is our retry
      streamRetries: 0,
      onError: () => { failed = true; },
      onWarning: () => {}, // we drop Gemini signatures on purpose, see withoutProviderData
      onStepEnd: (step) => {
        newMessages.push(...step.response.messages);
        calls.push({
          model: answeredBy() ?? 'unknown',
          input_tokens: step.usage.inputTokens ?? 0,
          output_tokens: step.usage.outputTokens ?? 0,
        });
      },
    });
    const chunks = toUIMessageStream({ stream: result.stream, tools, sendStart: false, sendFinish: false, sendReasoning: false });
    for await (const chunk of chunks) if (chunk.type !== 'error') writer.write(chunk);
  } catch (error) {
    console.error('Genie turn failed:', (error as Error).name);
    failed = true;
  }

  // The last word is written by code when an order was previewed or placed, or when no model answered.
  const { text, pendingConfirmationId } = outcome(runs);
  const closing = [text, failed && !text ? BUSY_TEXT : null].filter(Boolean).join('\n\n');
  if (closing) {
    writeText(writer, closing);
    newMessages.push({ role: 'assistant', content: closing });
  }

  const input = calls.reduce((sum, call) => sum + call.input_tokens, 0);
  const output = calls.reduce((sum, call) => sum + call.output_tokens, 0);
  return {
    newMessages,
    pendingConfirmationId,
    metadata: {
      model: answeredBy(),
      calls,
      usage: { input_tokens: input, output_tokens: output, total_tokens: input + output },
      tool_calls: runs.length,
      pending_confirmation_id: pendingConfirmationId,
      busy: failed,
    },
  };
}

/** Stop calling the model once code can finish the reply: a clean preview, or any answer from place_order. */
function codeAnswers(runs: ToolRun[]): StopCondition<any> {
  let seen = 0;
  return () => {
    const step = runs.slice(seen);
    seen = runs.length;
    const succeeded = (name: string) => step.some((run) => run.name === name && !run.failed);
    // needs_second_confirmation stops here too, so the model can never answer it for the user.
    if (succeeded('place_order')) return true;
    return succeeded('preview_order') && !step.some((run) => run.failed);
  };
}

/** What the user must be told, and which confirmation (if any) they may say yes to next. */
export function outcome(runs: ToolRun[]): { text: string | null; pendingConfirmationId: string | null } {
  let state: ReturnType<typeof outcome> = { text: null, pendingConfirmationId: null };
  for (const { name, output, failed } of runs) {
    if (failed) continue;
    if (name === 'preview_order') {
      const preview = PreviewOutput.parse(output);
      state = { text: previewText(preview), pendingConfirmationId: preview.confirmation_id };
    } else if (name === 'place_order') {
      const placed = PlaceOutput.parse(output);
      state = { text: placeText(placed), pendingConfirmationId: placed.confirmation_id ?? null };
    } else if (name === 'add_to_cart') {
      state = { text: null, pendingConfirmationId: null }; // the cart changed, so an earlier preview is void
    }
  }
  return state;
}

function writeText(writer: UIMessageStreamWriter, text: string) {
  const id = crypto.randomUUID();
  writer.write({ type: 'text-start', id });
  writer.write({ type: 'text-delta', id, delta: text });
  writer.write({ type: 'text-end', id });
}
