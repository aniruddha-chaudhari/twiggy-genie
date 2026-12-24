import { count, eq } from 'drizzle-orm';
import { beforeAll, expect, test } from 'vitest';
import { issueToken, resolveToken } from '../src/auth/tokens.js';
import { createApp } from '../src/create-app.js';
import type { Db } from '../src/db/client.js';
import { dishes, restaurants, tokens } from '../src/db/schema.js';
import { seed } from '../src/db/seed.js';
import { testDb, testUser } from './support/db.js';

let db: Db;
beforeAll(async () => { db = await testDb(); }, 60_000);

test('seeding twice keeps 120 restaurants, 3000 dishes and the original ids', async () => {
  await seed(db);
  expect((await db.select({ n: count() }).from(restaurants))[0]!.n).toBe(120);
  expect((await db.select({ n: count() }).from(dishes))[0]!.n).toBe(3000);
  const [d] = await db.select().from(dishes).where(eq(dishes.id, 'D0001'));
  expect(d).toMatchObject({ restaurantId: 'R001', name: 'Mysore Masala Dosa', price: 343 });
});

test('a token resolves to its user, is stored hashed, and dies when revoked or expired', async () => {
  const user = await testUser(db);
  const { id, token } = await issueToken(db, { userId: user.id, kind: 'mcp', days: 1 });
  expect((await resolveToken(db, token))?.userId).toBe(user.id);
  expect((await db.select().from(tokens).where(eq(tokens.id, id)))[0]!.tokenHash).not.toContain(token);
  await db.update(tokens).set({ revokedAt: new Date() }).where(eq(tokens.id, id));
  expect(await resolveToken(db, token)).toBeNull();
  const old = await issueToken(db, { userId: user.id, kind: 'mcp', days: -1 });
  expect(await resolveToken(db, old.token)).toBeNull();
  expect(await resolveToken(db, 'twg_wrong')).toBeNull();
});

test('the app answers', async () => {
  const res = await createApp(db).request('/api/health');
  expect([res.status, await res.json()]).toEqual([200, { ok: true }]);
});
