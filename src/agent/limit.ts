import type { ModelMessage } from 'ai';

const AMOUNT = String.raw`(?:₹|rs\.?|inr|rupees)?\s*(\d[\d,]*)(?!\d)`;
/** "under 300", "keep it below ₹1,500", "budget is 400", "max 250". */
const BEFORE = new RegExp(String.raw`\b(?:under|below|within|less than|up ?to|at most|(?:no|not) more than|max(?:imum)?|budget(?: is| of| to)?)\s*${AMOUNT}`, 'gi');
/** "300 se kam", "300 ke andar", "300 tak", "300 max". */
const AFTER = new RegExp(String.raw`${AMOUNT}\s*(?:rs|rupees|rupaye|₹)?\s*(?:se kam|ke andar|ke under|ke neeche|tak|max)\b`, 'gi');
/** "under 30 minutes" is a time, "4 people" a count, and "150 each" is not a limit on the whole order. */
const NOT_A_TOTAL = /^\s*(?:rs|rupees|₹)?\s*(?:-\s*)?(?:min|mins|minutes?|hours?|hrs?|km|people|persons?|each|per|a piece|plates?)\b/i;

/** The price limit in one message, or null. If there are several, the last one counts. */
export function statedLimit(text: string): number | null {
  const found = [...text.matchAll(BEFORE), ...text.matchAll(AFTER)]
    .filter((match) => !NOT_A_TOTAL.test(text.slice(match.index + match[0].length)))
    .sort((a, b) => a.index - b.index);
  const amount = Number(found.at(-1)?.[1]?.replaceAll(',', ''));
  return amount > 0 ? amount : null;
}

/**
 * The latest price limit the user stated since their last order.
 * Code reads it from the user's own words, because a model forgot one: asked for "a dessert under 150",
 * it offered a ₹272 dish two messages later, and the order went through.
 */
export function limitInForce(messages: ModelMessage[]): number | null {
  let limit: number | null = null;
  for (const { role, content } of messages) {
    if (typeof content !== 'string') continue;
    if (role === 'user') limit = statedLimit(content) ?? limit;
    if (role === 'assistant' && content.startsWith('Order placed')) limit = null; // written by placeText
  }
  return limit;
}
