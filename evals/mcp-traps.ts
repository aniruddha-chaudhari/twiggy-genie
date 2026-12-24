/**
 * Runs the 15 traps against /mcp. No AI model, no quota.
 *   pnpm eval:mcp --base https://example.vercel.app
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { mcpUsers } from './lib/mcp-user.js';
import { runTrap, traps, type TrapResult } from './lib/traps.js';

const { values: args } = parseArgs({ options: { base: { type: 'string', default: 'http://localhost:3000' } } });
const base = args.base.replace(/\/$/, '');
const users = mcpUsers(base);

const results: TrapResult[] = [];
for (const trap of traps) {
  const result = await runTrap(trap, users.newUser);
  results.push(result);
  console.log(`${result.status.padEnd(7)} ${result.name}${result.reason ? `\n        ${result.reason}` : ''}`);
}
await users.closeAll();

const passed = results.filter((r) => r.status === 'pass').length;
const table = [
  `${passed} of ${results.length} passed against ${base}.`, '',
  '| # | Trap | Result |', '|---|---|---|',
  ...results.map((r, i) => `| ${i + 1} | ${r.name} | ${r.status.replace('_', ' ')}${r.reason ? `: ${r.reason.replace(/\|/g, '\\|').slice(0, 200)}` : ''} |`), '',
].join('\n');
const dir = new URL('./results/', import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL('mcp-traps.json', dir), JSON.stringify({ base, ran_at: new Date().toISOString(), passed, results }, null, 1));
writeFileSync(new URL('mcp-traps.md', dir), table);
console.log(`\n${passed} of ${results.length} passed`);
if (passed < results.length) process.exitCode = 1;
