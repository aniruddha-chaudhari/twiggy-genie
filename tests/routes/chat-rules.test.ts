import { beforeAll, expect, test } from 'vitest';
import type { Db } from '../../src/db/client.js';
import { issueToken } from '../../src/auth/tokens.js';
import { createApp } from '../../src/create-app.js';
import { createCommerce } from '../../src/services/index.js';
import { testDb, testUser } from '../support/db.js';

let db: Db;
beforeAll(async () => { db = await testDb(); });

test('an unknown allergy said in chat blocks adding until the user saves their profile on the web', async () => {
  const commerce = createCommerce(db);
  const app = createApp(db, commerce);
  const user = await testUser(db);
  const patch = async (kind: 'session' | 'mcp', body: object) => {
    const { token } = await issueToken(db, { userId: user.id, kind, days: 1 });
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    return (await app.request('/api/me', { method: 'PATCH', headers, body: JSON.stringify(body) })).status;
  };
  const add = () => commerce.addToCart(user.id, { dish_id: 'D0001' });

  await expect(commerce.addToCart(user.id, { dish_id: 'D0001', exclude_allergens: ['mushroom'] }))
    .rejects.toMatchObject({ code: 'UNVERIFIED_ALLERGEN' });
  await expect(add()).rejects.toMatchObject({ code: 'UNVERIFIED_ALLERGEN' });

  // An assistant's token cannot clear it, and neither can an unrelated edit.
  expect(await patch('mcp', { allergens: [] })).toBe(403);
  expect(await patch('session', { name: 'New name' })).toBe(200);
  await expect(add()).rejects.toMatchObject({ code: 'UNVERIFIED_ALLERGEN' });

  expect(await patch('session', { allergens: [] })).toBe(200);
  expect((await add()).cart.items).toHaveLength(1);
});
