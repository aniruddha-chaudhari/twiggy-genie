/**
 * Runs the 40 intents through Genie's chat.
 *   pnpm eval --base https://example.vercel.app          start, or resume where it stopped
 *   pnpm eval --base ... --fresh                         start again, archiving the old results
 *   pnpm eval --base ... --only 3,12                     try a few, saved apart from the real results
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { intents } from './lib/dataset.js';
import { markdown, summarise } from './lib/report.js';
import { runIntent, type IntentResult } from './lib/run-intent.js';
import { scoreIntent } from './lib/score.js';

const { values: args } = parseArgs({
  options: {
    base: { type: 'string', default: 'http://localhost:3000' },
    fresh: { type: 'boolean', default: false },
    only: { type: 'string' },
    pause: { type: 'string', default: '5' }, // seconds between intents, to stay under per-minute limits
  },
});
const base = args.base.replace(/\/$/, '');
const only = args.only?.split(',').map(Number);
const chosen = only ? intents.filter((i) => only.includes(i.id)) : intents;
if (!chosen.length) throw new Error('--only matched no intent');

const dir = new URL('./results/', import.meta.url);
mkdirSync(dir, { recursive: true });
const file = new URL(only ? 'partial.json' : 'intents.json', dir);
const firstRun = new URL('intents-first-run.json', dir);

type Saved = { base: string; summary: unknown; results: IntentResult[] };
let results: IntentResult[] = [];
if (existsSync(file) && !only) {
  if (args.fresh) renameSync(file, new URL(`intents-until-${Date.now()}.json`, dir));
  else {
    const saved: Saved = JSON.parse(readFileSync(file, 'utf8'));
    if (saved.base !== base) throw new Error(`Saved results are from ${saved.base}. Use --fresh to start again.`);
    // Mark the saved conversations again, so every result follows the current rules in score.ts.
    results = saved.results.map((r) => {
      if (r.status === 'not_run') return r;
      const { pass, violations, failures } = scoreIntent(intents.find((i) => i.id === r.id)!, r.transcript);
      return { ...r, status: pass ? 'pass' : 'fail', violations, failures };
    });
  }
}

function save() {
  const summary = summarise(results, chosen.length);
  writeFileSync(file, JSON.stringify({ base, summary, results } satisfies Saved, null, 1));
  if (!only) writeFileSync(new URL('intents.md', dir), markdown(summary, results, base));
  return summary;
}

let interruptedInARow = 0;
for (const intent of chosen) {
  const before = results.find((r) => r.id === intent.id);
  if (before && before.status !== 'not_run') continue; // a finished intent is never run again
  console.log(`#${intent.id} ${intent.text}`);
  const result = await runIntent(base, intent);
  if (before) result.interrupted.unshift(...before.interrupted);
  results = [...results.filter((r) => r.id !== intent.id), result].sort((a, b) => a.id - b.id);
  save();
  console.log(`  ${result.status} ${[...result.violations, ...result.failures].join('; ')}`);

  interruptedInARow = result.status === 'not_run' ? interruptedInARow + 1 : 0;
  if (interruptedInARow === 3) {
    console.log('Three intents in a row could not run. The daily limit may be used up: run the same command again later.');
    break;
  }
  await new Promise((done) => setTimeout(done, Number(args.pause) * 1000));
}

const summary = save();
// Keep the first complete run, failures included, before anything is fixed.
if (!only && summary.not_run === 0 && !existsSync(firstRun)) copyFileSync(file, firstRun);
console.log(markdown(summary, results, base));
if (summary.passed < summary.planned) process.exitCode = 1;
