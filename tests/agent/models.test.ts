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

test('a failed model leads again after a minute, and is still tried if the others fail', async () => {
  const cooldowns = new Map<string, number>();
  const a = fakeModel('a', [rateLimited(), says('2'), says('3')]);
  const b = fakeModel('b', [says('1'), rateLimited()]);
  const ask = async () => { const { model, answeredBy } = chain([a, b], cooldowns); await model.doStream(call); return answeredBy(); };
  expect(await ask()).toBe('b');
  expect(await ask()).toBe('a'); // a is resting, but b fails, so a is asked after all
  vi.advanceTimersByTime(61_000);
  expect(await ask()).toBe('a');
});

test('a slow failure rests longer than a quick one, so it is tried last when all are resting', async () => {
  const inOneMinute = Date.now() + 60_000;
  const cooldowns = new Map([['slow', inOneMinute + 240_000], ['quick', inOneMinute]]);
  const { model, answeredBy } = chain([fakeModel('slow', [says('1')]), fakeModel('quick', [says('2')])], cooldowns);
  await model.doStream(call);
  expect(answeredBy()).toBe('quick');
});

test('when every other model fails, a silent one gets a second, longer try', async () => {
  let tries = 0;
  const answer = fakeModel('slow', [says('Hi')]);
  const slow = new MockLanguageModelV4({
    modelId: 'slow',
    doStream: (options) => new Promise((resolve, reject) => {
      tries++;
      setTimeout(() => { if (!options.abortSignal!.aborted) resolve(answer.doStream(options)); }, 9_000);
      options.abortSignal!.addEventListener('abort', () => reject(options.abortSignal!.reason));
    }),
  });
  const { model, answeredBy } = chain([slow, fakeModel('b', [rateLimited()])]);
  const reply = model.doStream(call);
  await vi.advanceTimersByTimeAsync(6_100 + 9_100);
  await reply;
  expect([answeredBy(), tries]).toEqual(['slow', 2]);
});
