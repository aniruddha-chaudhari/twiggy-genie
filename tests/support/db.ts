import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import type { Db } from '../../src/db/client.js';
import * as schema from '../../src/db/schema.js';
import { seed } from '../../src/db/seed.js';

/** A fresh in-memory Postgres with the real migrations and the full dataset. */
export async function testDb(): Promise<Db> {
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: 'drizzle' });
  await seed(db as unknown as Db);
  return db as unknown as Db;
}

export async function testUser(db: Db, over: Partial<typeof schema.users.$inferInsert> = {}) {
  const [user] = await db.insert(schema.users).values({
    kind: 'eval', name: 'Test', diet: 'nonveg', city: 'Bengaluru', address: '1 Test Street', lat: 12.97, lng: 77.59, ...over,
  }).returning();
  return user!;
}
