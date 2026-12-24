import { drizzle } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import pg from 'pg';
import * as schema from './schema.js';

/** Works for Neon in production and in-memory PGlite in tests. Transactions have this type too. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export function connect(url = process.env.DATABASE_URL) {
  if (!url) throw new Error('DATABASE_URL is not set');
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  return { db: drizzle(pool, { schema }) as unknown as Db, close: () => pool.end(), pool };
}
