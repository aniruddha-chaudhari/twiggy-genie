import type { ModelMessage } from 'ai';

/** Phrases that mean yes. Matched first, because "do" alone is also Hindi for two ("haan do kar do"). */
const YES_PHRASES = /\b(go ahead|do it|order it|kar do|kar de|kar dijiye|mangwa do)\b/g;
/** Words that can mean yes on their own, in English and Hinglish. */
const YES = new Set([
  'yes', 'yeah', 'yep', 'yup', 'ok', 'okay', 'sure', 'confirm', 'confirmed', 'proceed', 'place',
  'haan', 'han', 'haa', 'ji', 'theek', 'thik', 'bilkul', 'chalega', 'kardo', 'karo', 'हाँ', 'हां', '👍',
]);
/** Words that may surround a yes without changing it. */
const FILLER = new Set(['it', 'the', 'my', 'this', 'order', 'please', 'pls', 'now', 'hai', 'bhai', 'yaar', 'genie']);

/**
 * True only when the whole message is a yes. This is an allow-list: one unknown word
 * ("yes but make it two", "yes 2", "ok cancel") makes it false, and Genie asks again.
 * A wrong "no" costs one more question. A wrong "yes" costs money.
 */
export function isClearYes(message: string): boolean {
  if (message.includes('?')) return false;
  const words = message.toLowerCase().replace(/[.,!\s]+/g, ' ').replace(YES_PHRASES, 'yes').trim().split(' ');
  return words.some((w) => YES.has(w)) && words.every((w) => YES.has(w) || FILLER.has(w));
}

/** Words that ask for a different cart, or that Genie uses when it asks about one. In English and Hinglish. */
const REPLACE = /\b(replac\w*|instead|swap|switch|clear|empty|discard|start (?:a )?(?:over|again|fresh|new)|new (?:cart|order)|hata\w*|badal\w*|badl\w*)\b/i;

/**
 * True if the user asked to replace the cart, or is answering Genie's question about it.
 * Otherwise a model could empty the cart without a word. One did, when asked for one more dish.
 */
export function mayReplaceCart(messages: ModelMessage[]): boolean {
  const said = messages.at(-1);
  if (said?.role === 'user' && REPLACE.test(textOf(said))) return true;
  const question = messages.slice(0, -1).findLast((m) => m.role === 'assistant' && textOf(m).trim());
  return !!question && textOf(question).includes('?') && REPLACE.test(textOf(question));
}

const textOf = ({ content }: ModelMessage) => (typeof content === 'string' ? content
  : content.map((part) => (part.type === 'text' ? part.text : '')).join(' '));
