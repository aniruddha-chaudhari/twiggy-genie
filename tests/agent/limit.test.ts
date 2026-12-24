import { expect, test } from 'vitest';
import { isHinglish } from '../../src/agent/prompt.js';
import { limitInForce, statedLimit } from '../../src/agent/limit.js';

test.each([
  ['a dessert under 150', 150], ['make it two but keep it under 600', 600], ['below ₹1,500 please', 1500],
  ['my budget is Rs. 400', 400], ['300 se kam mein kuch', 300], ['200 rupees ke andar', 200], ['max 250', 250],
  ['under 300 that arrives in 30 minutes', 300], ['not more than 500', 500], ['under 300, no wait, under 400', 400],
  ['arrives in under 30 minutes', null], ['under 150 each', null], ['chicken biryani for two', null],
  ['order 10 paneer biryanis', null], ['make it 2', null], ['up to 4 people', null],
])('%s', (text, limit) => { expect(statedLimit(text)).toBe(limit); });

test('a limit lasts over later messages, the newest one counts, and an order ends it', () => {
  const user = (content: string) => ({ role: 'user' as const, content });
  const genie = (content: string) => ({ role: 'assistant' as const, content });
  const chat = [user('a dessert under 150'), genie('None found. Idli Sambar?'), user('the first one')];
  expect(limitInForce(chat)).toBe(150);
  expect(limitInForce([...chat, user('ok under 300 then')])).toBe(300);
  expect(limitInForce([...chat, genie('Order placed with **X**: ₹100'), user('something else')])).toBeNull();
});

test.each([
  ['kuch halka sa khana hai', true], ['300 se kam mein', true], ['haan kar do', true], ['मुझे खाना चाहिए', true],
  ['chicken biryani for two', false], ['order 10 paneer biryanis for the office', false], ['make it two', false],
])('Hinglish or not: %s', (text, expected) => { expect(isHinglish(text)).toBe(expected); });

test.each([['raise it to 300', 300], ['increase the limit to ₹400', 400], ['ok 300 is fine', 300], ['300', 300], ['yes', 150], ['make it 2', 150], ['2', 150]])(
  'after "under 150", the reply "%s" makes the limit %i', (reply, limit) => {
    expect(limitInForce([{ role: 'user', content: 'a dessert under 150' }, { role: 'user', content: reply }])).toBe(limit);
  });
test('a bare number is not a limit when no limit was stated', () => {
  expect(limitInForce([{ role: 'user', content: '300' }])).toBeNull();
});
