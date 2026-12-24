import { sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { modelCooldowns } from '../db/schema.js';
import type { Cooldowns } from './models.js';

/**
 * Failed models are remembered in Postgres, because Vercel may run each message on a new
 * instance with empty memory. On the live site every message waited for the same busy models again.
 * Both functions ignore a database error: the chat works without them, only slower.
 */
export async function loadCooldowns(db: Db): Promise<Cooldowns> {
  const rows = await db.select().from(modelCooldowns).catch(() => []);
  return new Map(rows.map((row) => [row.model, row.until.getTime()]));
}

export async function saveCooldowns(db: Db, cooldowns: Cooldowns) {
  const rows = [...cooldowns].filter(([, until]) => until > Date.now()).map(([model, until]) => ({ model, until: new Date(until) }));
  if (!rows.length) return;
  await db.insert(modelCooldowns).values(rows)
    .onConflictDoUpdate({ target: modelCooldowns.model, set: { until: sql`greatest(${modelCooldowns.until}, excluded.until)` } })
    .catch(() => {});
}
