import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { tokens } from '../db/schema.js';

export type TokenKind = 'session' | 'mcp' | 'eval';
export type AuthContext = { userId: string; tokenId: string; kind: TokenKind };

// Tokens are 256 random bits, so a fast hash is enough. Passwords need scrypt instead.
const hash = (raw: string) => createHash('sha256').update(raw).digest('hex');

export async function issueToken(db: Db, input: { userId: string; kind: TokenKind; label?: string; days: number }) {
  const token = `twg_${randomBytes(32).toString('base64url')}`;
  const expiresAt = new Date(Date.now() + input.days * 86_400_000);
  const [row] = await db.insert(tokens)
    .values({ userId: input.userId, kind: input.kind, label: input.label ?? '', tokenHash: hash(token), expiresAt })
    .returning({ id: tokens.id });
  return { id: row!.id, token, expiresAt }; // the only moment the raw token exists
}

export async function resolveToken(db: Db, raw: string | undefined): Promise<AuthContext | null> {
  if (!raw?.startsWith('twg_')) return null;
  const [row] = await db.select({ userId: tokens.userId, tokenId: tokens.id, kind: tokens.kind }).from(tokens)
    .where(and(eq(tokens.tokenHash, hash(raw)), isNull(tokens.revokedAt), gt(tokens.expiresAt, new Date())));
  return row ?? null;
}

/** Matches on the owner and kind too, so nobody can revoke another user's token. False if nothing matched. */
export async function revokeToken(db: Db, input: { id: string; userId: string; kind: TokenKind }) {
  const rows = await db.update(tokens).set({ revokedAt: new Date() })
    .where(and(eq(tokens.id, input.id), eq(tokens.userId, input.userId), eq(tokens.kind, input.kind), isNull(tokens.revokedAt)))
    .returning({ id: tokens.id });
  return rows.length > 0;
}

export const bearer = (header: string | undefined) => header?.match(/^Bearer\s+(\S+)$/i)?.[1];
