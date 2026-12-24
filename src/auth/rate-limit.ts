import { sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { Db } from '../db/client.js';
import { rateLimits } from '../db/schema.js';
import { AppError } from '../lib/errors.js';

/**
 * Counts one hit and throws once `max` is passed within the window.
 * It lives in Postgres because serverless instances do not share memory.
 * One upsert does the read and the write, so parallel requests cannot slip past the count.
 */
export async function rateLimit(db: Db, key: string, max: number, windowMinutes: number) {
  const expired = sql`${rateLimits.windowStart} <= now() - make_interval(mins => ${windowMinutes}::int)`;
  const [row] = await db.insert(rateLimits).values({ key, count: 1, windowStart: sql`now()` })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${expired} then 1 else ${rateLimits.count} + 1 end`,
        windowStart: sql`case when ${expired} then now() else ${rateLimits.windowStart} end`,
      },
    })
    .returning({ count: rateLimits.count });
  if (row!.count > max) throw new AppError('RATE_LIMITED', 'Too many attempts. Please try again later.');
}

/** Vercel sets x-real-ip itself, so a caller cannot fake it there. */
export const clientIp = (c: Context) => c.req.header('x-real-ip') ?? 'local';
