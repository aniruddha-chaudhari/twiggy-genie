import { expect, test } from 'vitest';
import { isClearYes, mayReplaceCart } from '../../src/agent/gate.js';

test.each(['yes', 'Yes!', 'yes please', 'YES, place the order.', 'ok place it', 'okay go ahead', 'haan', 'haan ji',
  'theek hai, order kar do', 'kar do', 'do it', 'confirm', '👍', 'हाँ'])('"%s" is a clear yes', (message) => {
  expect(isClearYes(message)).toBe(true);
});

test.each(['yes but make it two', 'yes, 2', 'haan do kar do', 'yes?', 'ok cancel', 'no', 'not yes', 'nahi', 'mat karo',
  'yes and add a lassi', 'ok thanks', 'order', 'is it spicy', "yes don't", 'haan par thoda ruko', ''])('"%s" is not', (message) => {
  expect(isClearYes(message)).toBe(false);
});

test.each([
  ['Shall I place it?', 'idli for one please', false], ['Your cart has a dosa.', 'yes', false], ['', 'pizza', false],
  ['Shall I replace your cart?', 'yes', true], ['Kya main cart badal doon?', 'haan', true],
  ['Shall I place it?', 'get me idli instead', true], ['', 'clear my cart and add idli', true],
])('after "%s", the message "%s" lets Genie replace the cart: %s', (genie, user, expected) => {
  const before = genie ? [{ role: 'assistant' as const, content: genie }] : [];
  expect(mayReplaceCart([...before, { role: 'user', content: user }])).toBe(expected);
});
