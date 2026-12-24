import { createGoogle } from '@ai-sdk/google';
import { createGroq } from '@ai-sdk/groq';
import type { LanguageModel } from 'ai';

/** The provider-level model type (the AI SDK's public `LanguageModel` also allows plain strings). */
export type Model = Extract<LanguageModel, { specificationVersion: 'v4' }>;
type CallOptions = Parameters<Model['doStream']>[0];
type StreamResult = Awaited<ReturnType<Model['doStream']>>;
type StreamPart = StreamResult['stream'] extends ReadableStream<infer P> ? P : never;

export type Candidate = { model: Model; providerOptions?: CallOptions['providerOptions'] };

/**
 * How long a failed model rests. A quick refusal (HTTP 429 or 503) costs the user nothing and often passes
 * within a minute. A slow failure made the user wait, and those busy periods last for minutes.
 */
const restMs = (failedAfterMs: number) => (failedAfterMs < 2_000 ? 60_000 : 5 * 60_000);
/** A healthy model starts within 2 to 4 seconds. A busy free one may stay silent for 30, so do not wait for it. */
const FIRST_OUTPUT_MS = 6_000;
/** When every model has failed, the silent ones get one longer try. A slow answer is better than "busy". */
const LAST_CHANCE_MS = 20_000;
const NO_OUTPUT = 'No output in time';

/** Best model first. Free limits are counted per model, so each one adds its own quota. Groq is used only if its key is set. */
export function defaultModels(): Candidate[] {
  const { GEMINI_API_KEY, GROQ_API_KEY } = process.env;
  const candidates: Candidate[] = [];
  if (GEMINI_API_KEY) {
    const google = createGoogle({ apiKey: GEMINI_API_KEY });
    candidates.push(
      { model: google('gemini-helium'), providerOptions: { google: { thinkingConfig: { thinkingLevel: 'low' } } } },
      { model: google('gemini-3.8-flash') },
      { model: google('gemini-3-flash-preview') },
      { model: google('gemini-3.5-flash-lite') },
      { model: google('gemini-3.1-flash-lite') },
    );
  }
  if (GROQ_API_KEY) candidates.push({ model: createGroq({ apiKey: GROQ_API_KEY })('openai/gpt-oss-120b') });
  return candidates;
}

/** Model id to the time it may lead again. Kept between messages by cooldowns.ts, so one slow model delays one message, not all. */
export type Cooldowns = Map<string, number>;

/**
 * One model that is really a list of models. Create one per chat turn.
 *
 * The switch happens inside a single model call, below the tool loop. So when a model fails
 * half way through a turn, the next one receives the same messages, including the results of
 * tools that already ran. No tool runs again.
 */
export function fallbackModel(candidates: Candidate[], cooldowns: Cooldowns) {
  let answeredBy: string | null = null;

  async function doStream(options: CallOptions): Promise<StreamResult> {
    // Resting models go to the back, the one due back soonest first. They are still tried before giving up.
    const restsUntil = ({ model }: Candidate) => {
      const until = cooldowns.get(model.modelId) ?? 0;
      return until > Date.now() ? until : 0;
    };
    const queue = [...candidates].sort((a, b) => restsUntil(a) - restsUntil(b)); // ties keep the best-first order
    // Models that were only silent are added to the end once, with more time.
    const tries = queue.map((candidate) => ({ ...candidate, waitMs: FIRST_OUTPUT_MS }));
    for (const { model, providerOptions, waitMs } of tries) {
      const startedAt = Date.now();
      try {
        const prompt = answeredBy === model.modelId ? options.prompt : withoutProviderData(options.prompt);
        const result = await startStream(model, { ...options, prompt, providerOptions }, waitMs);
        answeredBy = model.modelId;
        return result;
      } catch (error) {
        if (options.abortSignal?.aborted) throw error;
        if (waitMs === FIRST_OUTPUT_MS && (error as Error).message === NO_OUTPUT) {
          tries.push({ model, providerOptions, waitMs: LAST_CHANCE_MS });
        }
        cooldowns.set(model.modelId, Date.now() + restMs(Date.now() - startedAt));
        console.warn(`Genie: ${model.modelId} failed (${reason(error)}), trying the next model`);
      }
    }
    throw new Error('Every model failed or is rate limited');
  }

  const model: Model = {
    specificationVersion: 'v4',
    provider: 'genie',
    modelId: 'fallback',
    supportedUrls: {},
    doStream,
    doGenerate: () => { throw new Error('Genie only streams'); },
  };
  return { model, answeredBy: () => answeredBy };
}

/** For the log. Never the full error, which contains the user's messages. */
function reason(error: unknown) {
  const { statusCode, message } = error as { statusCode?: number; message?: string };
  return statusCode ? `HTTP ${statusCode}` : String(message).slice(0, 80);
}

/**
 * Starts a model and waits for its first visible output. Until then the user has seen nothing,
 * so any failure (an HTTP error, an error inside the stream, silence, an empty reply) is safe to retry elsewhere.
 */
async function startStream(model: Model, options: CallOptions, waitMs: number): Promise<StreamResult> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(new Error(NO_OUTPUT)), waitMs);
  const abortSignal = options.abortSignal ? AbortSignal.any([options.abortSignal, timeout.signal]) : timeout.signal;
  try {
    const result = await model.doStream({ ...options, abortSignal });
    const reader = result.stream.getReader();
    const held: StreamPart[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done || value.type === 'finish') throw new Error('Empty reply');
      if (value.type === 'error') throw value.error;
      held.push(value);
      if ((value.type === 'text-delta' && value.delta) || value.type === 'tool-input-start' || value.type === 'tool-call') break;
    }
    const stream = new ReadableStream<StreamPart>({
      start(controller) { for (const part of held) controller.enqueue(part); },
      async pull(controller) {
        const { done, value } = await reader.read();
        if (done) controller.close(); else controller.enqueue(value);
      },
      cancel: (reason) => reader.cancel(reason),
    });
    return { ...result, stream };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Gemini signs its tool calls, and the SDK copies the signature to the tool result as well.
 * A signature is only valid for the model that made it, so drop them when switching.
 */
function withoutProviderData(prompt: CallOptions['prompt']): CallOptions['prompt'] {
  return prompt.map((message) => {
    if (message.role === 'assistant') return { ...message, content: message.content.map((part) => ({ ...part, providerOptions: undefined })) };
    if (message.role === 'tool') return { ...message, content: message.content.map((part) => ({ ...part, providerOptions: undefined })) };
    return message;
  });
}
