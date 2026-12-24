import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fallbackModel, type Candidate } from '../../src/agent/models.js';
import { fakeModel, rateLimited, says } from './fakes.js';

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.useRealTimers(); });

const chain = (models: MockLanguageModelV4[], cooldowns = new Map<string, number>()) =>
  fallbackModel(models.map((model): Candidate => ({ model })), cooldowns);
const call = { prompt: [] };

test('a silent model is dropped after 6 seconds', async () => {
  const silent = new MockLanguageModelV4({
    modelId: 'silent',
    doStream: ({ abortSignal }) => new Promise((_, reject) => { abortSignal!.addEventListener('abort', () => reject(abortSignal!.reason)); }),
  });
  const { model, answeredBy } = chain([silent, fakeModel('b', [says('Hi')])]);
  const reply = model.doStream(call);
  await vi.advanceTimersByTimeAsync(5_900);
  expect(answeredBy()).toBeNull();
  await vi.advanceTimersByTimeAsync(200);
  await reply;
  expect(answeredBy()).toBe('b');
});

test('a failed model leads again after 5 minutes, and is still tried if the others fail', async () => {
  const cooldowns = new Map<string, number>();
  const a = fakeModel('a', [rateLimited(), says('2'), says('3')]);
  const b = fakeModel('b', [says('1'), rateLimited()]);
  const ask = async () => { const { model, answeredBy } = chain([a, b], cooldowns); await model.doStream(call); return answeredBy(); };
  expect(await ask()).toBe('b');
  expect(await ask()).toBe('a'); // a is resting, but b fails, so a is asked after all
  vi.advanceTimersByTime(5 * 60_000 + 1);
  expect(await ask()).toBe('a');
});
