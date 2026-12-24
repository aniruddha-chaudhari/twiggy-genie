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
