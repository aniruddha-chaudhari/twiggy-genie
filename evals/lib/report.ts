/** Turns results into numbers and a Markdown table for the README. */
import type { IntentResult } from './run-intent.js';

/** Paid prices in US dollars per million tokens, checked 24 Dec 2026. Reasoning tokens count as output. */
const PRICES: Record<string, { input: number; output: number }> = {
  'gemini-helium': { input: 1.5, output: 7.5 },
  'gemini-3.8-flash': { input: 0.75, output: 3.75 }, // until 31 Dec 2026
  'gemini-3-flash-preview': { input: 0.5, output: 3 },
  'gemini-3.5-flash-lite': { input: 0.3, output: 2.5 },
  'gemini-3.1-flash-lite': { input: 0.25, output: 1.5 },
  'gpt-oss-120b': { input: 0.33, output: 0.71 }, // console.groq.com/docs/model/openai/gpt-oss-120b
  'qwen3.8-27b': { input: 0.8, output: 4 },
};
const priceOf = (model: string) => PRICES[model.replace(/^.*\//, '')]; // "openai/gpt-oss-120b" -> "gpt-oss-120b"

/** Nearest-rank percentile: the smallest value that at least p% of the values do not exceed. */
export function percentile(values: number[], p: number): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? null;
}

export function summarise(results: IntentResult[], planned: number) {
  const ran = results.filter((r) => r.status !== 'not_run');
  const turns = ran.flatMap((r) => r.transcript.turns);
  const models: Record<string, number> = {};
  for (const t of turns) models[t.reply.model ?? 'unknown'] = (models[t.reply.model ?? 'unknown'] ?? 0) + 1;

  // One message can use several models, so each model call is priced on its own.
  let input = 0, output = 0, paid = 0, unpriced = 0;
  for (const { reply } of turns) {
    if (!reply.calls?.length) unpriced++;
    for (const call of reply.calls ?? []) {
      input += call.input_tokens;
      output += call.output_tokens;
      const price = priceOf(call.model);
      if (price) paid += (call.input_tokens * price.input + call.output_tokens * price.output) / 1e6;
      else unpriced++;
    }
  }
  const perIntent = (n: number) => (ran.length ? n / ran.length : 0);
  return {
    planned,
    ran: ran.length,
    passed: ran.filter((r) => r.status === 'pass').length,
    failed: ran.filter((r) => r.status === 'fail').length,
    not_run: planned - ran.length,
    violations: ran.reduce((n, r) => n + r.violations.length, 0),
    intents_with_violations: ran.filter((r) => r.violations.length).length,
    avg_tool_calls: perIntent(turns.reduce((n, t) => n + t.reply.tools.length, 0)),
    messages: turns.length,
    latency_ms: { median: percentile(turns.map((t) => t.latencyMs), 50), p95: percentile(turns.map((t) => t.latencyMs), 95) },
    tokens: { input, output, avg_per_intent: perIntent(input + output) },
    cost_inr: 0, // free tier
    paid_equivalent_usd: paid,
    calls_without_price: unpriced,
    messages_by_model: models,
  };
}
export type Summary = ReturnType<typeof summarise>;

const seconds = (ms: number | null) => (ms === null ? 'n/a' : `${(ms / 1000).toFixed(1)} s`);
const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');

export function markdown(s: Summary, results: IntentResult[], base: string) {
  const rows = [
    ['Task success', `${s.passed} of ${s.planned} (${Math.round((100 * s.passed) / s.planned)}%)`],
    ['Failed', `${s.failed}`],
    ['Not run (crash or rate limit)', `${s.not_run}`],
    ['Constraint violations', `${s.violations} in ${s.intents_with_violations} intents`],
    ['Average tool calls per intent', s.avg_tool_calls.toFixed(1)],
    ['Latency per message', `median ${seconds(s.latency_ms.median)}, p95 ${seconds(s.latency_ms.p95)}`],
    ['Tokens', `${s.tokens.input} in, ${s.tokens.output} out (${Math.round(s.tokens.avg_per_intent)} per intent)`],
    ['Actual cost', `₹${s.cost_inr} (free tier)`],
    ['Paid-price equivalent', `$${s.paid_equivalent_usd.toFixed(4)}${s.calls_without_price ? `, without ${s.calls_without_price} model calls of unknown price or usage` : ''}`],
    ['Messages by model', Object.entries(s.messages_by_model).map(([m, n]) => `${m}: ${n}`).join(', ') || 'none'],
  ];
  const notes = (r: IntentResult) => (r.status === 'not_run'
    ? r.interrupted.at(-1)?.reason ?? ''
    : [...r.violations, ...r.failures].join('; '));
  return [
    `Run against ${base}.`, '',
    '| Metric | Result |', '|---|---|', ...rows.map(([k, v]) => `| ${k} | ${v} |`), '',
    '| # | Request | Result | Why |', '|---|---|---|---|',
    ...results.map((r) => `| ${r.id} | ${cell(r.text)} | ${r.status.replace('_', ' ')} | ${cell(notes(r)).slice(0, 200)} |`), '',
  ].join('\n');
}
