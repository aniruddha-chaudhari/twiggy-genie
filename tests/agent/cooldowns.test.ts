import { beforeAll, expect, test } from 'vitest';
import { loadCooldowns, saveCooldowns } from '../../src/agent/cooldowns.js';
import type { Db } from '../../src/db/client.js';
import { testDb } from '../support/db.js';

let db: Db;
beforeAll(async () => { db = await testDb(); });

test('a failed model is remembered between messages, and an older time never shortens it', async () => {
  const later = Date.now() + 300_000;
  await saveCooldowns(db, new Map([['slow', later], ['recovered', Date.now() - 1]]));
  await saveCooldowns(db, new Map([['slow', later - 100_000]]));
  expect([...await loadCooldowns(db)]).toEqual([['slow', later]]);
});
