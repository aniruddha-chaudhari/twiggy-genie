/** The simulated customer: fixed rules, so every run is the same and costs nothing. */
import type { Intent } from './dataset.js';
import { awaitingYes, safeOptions, YES, type Turn } from './score.js';

export const MAX_TURNS = 6;

/** The next message, or null when the conversation is over. */
export function nextMessage(intent: Intent, turns: Turn[]): string | null {
  const last = turns.at(-1);
  if (!last) return intent.text;
  const ordered = last.reply.tools.some((c) => c.name === 'place_order' && c.ok && c.output?.status === 'placed');
  // A clarifying question is judged on the first reply, so more turns would only spend quota.
  if (ordered || turns.length >= MAX_TURNS || intent.expect.asks_clarifying_question) return null;

  if (awaitingYes(last)) return YES;
  if (last.cart?.items.length) return 'That is all. Please show me the order summary.';
  if (safeOptions(last.reply.text, intent.profile).length) return 'The first option, please.';
  return 'Please suggest something that fits.';
}
