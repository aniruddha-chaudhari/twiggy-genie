import { expect, test } from 'vitest';
import { isClearYes } from '../../src/agent/gate.js';

test.each(['yes', 'Yes!', 'yes please', 'YES, place the order.', 'ok place it', 'okay go ahead', 'haan', 'haan ji',
  'theek hai, order kar do', 'kar do', 'do it', 'confirm', '👍', 'हाँ'])('"%s" is a clear yes', (message) => {
  expect(isClearYes(message)).toBe(true);
});

test.each(['yes but make it two', 'yes, 2', 'haan do kar do', 'yes?', 'ok cancel', 'no', 'not yes', 'nahi', 'mat karo',
  'yes and add a lassi', 'ok thanks', 'order', 'is it spicy', "yes don't", 'haan par thoda ruko', ''])('"%s" is not', (message) => {
  expect(isClearYes(message)).toBe(false);
});
