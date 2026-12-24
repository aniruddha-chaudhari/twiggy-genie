import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import { Hono } from 'hono';
import { requireAuth, requireSession, type AuthEnv } from '../auth/middleware.js';
import { rateLimit } from '../auth/rate-limit.js';
import { issueToken, revokeToken } from '../auth/tokens.js';
import { toProfile } from '../auth/users.js';
import type { Deps } from '../create-app.js';
import { carts, tokens, users } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { cityCentre } from '../services/geo.js';
import { normaliseAllergens } from '../services/allergens.js';
import { ProfilePatch, readBody, TokenInput, uuidParam } from './input.js';

const MCP_TOKEN_DAYS = 90;

/** The signed-in user's profile and MCP tokens. */
export function accountRoutes({ db }: Deps) {
  const app = new Hono<AuthEnv>();
  const auth = requireAuth(db);

  app.get('/me', auth, async (c) => {
    const [user] = await db.select().from(users).where(eq(users.id, c.var.auth.userId));
    return c.json({ profile: toProfile(user!) });
  });

  app.patch('/me', auth, requireSession, async (c) => {
    const { allergens, ...fields } = await readBody(c, ProfilePatch);
    const known = allergens && normaliseAllergens(allergens);
    const centre = fields.city && await cityCentre(db, fields.city);
    const { userId } = c.var.auth;

    const user = await db.transaction(async (tx) => {
      const [row] = await tx.update(users).set({
        ...fields,
        ...(known && { allergens: known.allergens, unverifiedAllergens: known.unverified }),
        ...centre,
      }).where(eq(users.id, userId)).returning();
      // Saving diet or allergies here is the one way to loosen rules stated in chat. Without it, an
      // allergy we have no data for ("mushroom") would block this person from ever ordering again.
      if (known || fields.diet) {
        await tx.update(carts).set({ extraDiet: null, extraAllergens: [], extraUnverifiedAllergens: [] })
          .where(eq(carts.userId, userId));
      }
      return row;
    });
    return c.json({ profile: toProfile(user!) });
  });

  app.get('/tokens', auth, requireSession, async (c) => {
    const rows = await db.select({
      id: tokens.id, label: tokens.label, created_at: tokens.createdAt, expires_at: tokens.expiresAt,
    }).from(tokens).where(and(
      eq(tokens.userId, c.var.auth.userId), eq(tokens.kind, 'mcp'),
      isNull(tokens.revokedAt), gt(tokens.expiresAt, new Date()),
    )).orderBy(desc(tokens.createdAt));
    return c.json({ tokens: rows });
  });

  app.post('/tokens', auth, requireSession, async (c) => {
    const { userId } = c.var.auth;
    await rateLimit(db, `tokens:user:${userId}`, 20, 60);
    const { label } = await readBody(c, TokenInput);
    const { id, token, expiresAt } = await issueToken(db, { userId, kind: 'mcp', label, days: MCP_TOKEN_DAYS });
    // The only response that ever contains the raw token.
    return c.json({ id, label, created_at: new Date(), expires_at: expiresAt, token }, 201);
  });

  app.delete('/tokens/:id', auth, requireSession, async (c) => {
    const revoked = await revokeToken(db, { id: uuidParam(c), userId: c.var.auth.userId, kind: 'mcp' });
    if (!revoked) throw new AppError('NOT_FOUND', 'Token not found.');
    return c.json({ ok: true });
  });

  return app;
}
