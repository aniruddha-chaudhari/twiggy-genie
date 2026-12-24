import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import type { Db } from '../db/client.js';
import { AppError } from '../lib/errors.js';
import { bearer, issueToken, resolveToken, type AuthContext } from './tokens.js';

export const SESSION_COOKIE = 'twiggy_session';
export type AuthEnv = { Variables: { auth: AuthContext } };

/** The token from the Authorization header, or else from the session cookie. */
export const readToken = (c: Context) => {
  const header = c.req.header('authorization');
  return header === undefined ? getCookie(c, SESSION_COOKIE) : bearer(header);
};

/** Any valid token: web session, MCP or eval. Handlers read the user from `c.var.auth`. */
export const requireAuth = (db: Db) => createMiddleware<AuthEnv>(async (c, next) => {
  const auth = await resolveToken(db, readToken(c));
  if (!auth) throw new AppError('UNAUTHORIZED', 'Please log in.');
  c.set('auth', auth);
  await next();
});

/** Goes after requireAuth. Stops an assistant's token from loosening the diet or minting more tokens. */
export const requireSession = createMiddleware<AuthEnv>(async (c, next) => {
  if (c.var.auth.kind !== 'session') throw new AppError('FORBIDDEN', 'This needs a web login, not an API token.');
  await next();
});

export async function startSession(c: Context, db: Db, userId: string, days: number) {
  const { token } = await issueToken(db, { userId, kind: 'session', days });
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true, // page scripts cannot read it
    sameSite: 'Lax', // other sites cannot send it with a POST
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: days * 86_400,
  });
}

export const clearSession = (c: Context) => deleteCookie(c, SESSION_COOKIE, { path: '/' });
