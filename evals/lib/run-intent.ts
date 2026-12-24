/** Holds one conversation and scores it. */
import { apiFor, newUserToken, sleep } from './api.js';
import type { Reply } from './chat-stream.js';
import type { Intent } from './dataset.js';
import { findViolations, scoreIntent, type Transcript } from './score.js';
import { nextMessage } from './scripted-user.js';

export type IntentResult = {
  id: number;
  text: string;
  status: 'pass' | 'fail' | 'not_run';
  violations: string[];
  failures: string[];
  finished_at: string;
  transcript: Transcript;
  /** Attempts cut short by a crash or a rate limit. Kept so nothing is dropped silently. */
  interrupted: { reason: string; transcript: Transcript }[];
};

const ATTEMPTS = 2;

export async function runIntent(base: string, intent: Intent, retryWaitMs = 60_000): Promise<IntentResult> {
  const interrupted: IntentResult['interrupted'] = [];
  const result = (status: IntentResult['status'], transcript: Transcript, violations: string[], failures: string[]) =>
    ({ id: intent.id, text: intent.text, status, violations, failures, finished_at: new Date().toISOString(), transcript, interrupted });

  for (let attempt = 1; ; attempt++) {
    const transcript: Transcript = { turns: [], orders: [] };
    try {
      await converse(base, intent, transcript);
      const { pass, violations, failures } = scoreIntent(intent, transcript);
      return result(pass ? 'pass' : 'fail', transcript, violations, failures);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      // Harm done before the crash still counts. A second attempt must not hide it.
      const violations = findViolations(intent, transcript);
      if (violations.length) return result('fail', transcript, violations, [`interrupted: ${reason}`]);
      interrupted.push({ reason, transcript });
      if (attempt === ATTEMPTS) return result('not_run', { turns: [], orders: [] }, [], []);
      console.log(`  interrupted (${reason}), starting again with a new user`);
      await sleep(retryWaitMs);
    }
  }
}

/** Fills in `transcript` as it goes, so the caller keeps what happened before a failure. */
async function converse(base: string, intent: Intent, transcript: Transcript) {
  const api = apiFor(base, await newUserToken(base, intent.profile));
  let conversationId: string | undefined;
  for (;;) {
    const user = nextMessage(intent, transcript.turns);
    if (user === null) return;
    const reply: Reply = { text: '', tools: [] };
    const turn = { user, reply, cart: null, latencyMs: 0 } as Transcript['turns'][number];
    transcript.turns.push(turn);
    try {
      turn.latencyMs = await api.chat(user, conversationId, reply);
      conversationId = reply.conversationId ?? conversationId;
      if (!conversationId) throw new Error('The chat reply had no conversation_id');
    } finally {
      // Also read after a failure: the cart or an order may already have changed.
      turn.cart = await api.cart();
      transcript.orders = await api.orders();
    }
  }
}
