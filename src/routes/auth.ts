import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { clearSession, SESSION_COOKIE, startSession } from '../auth/middleware.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { clientIp, rateLimit } from '../auth/rate-limit.js';
import { issueToken, resolveToken, revokeToken } from '../auth/tokens.js';
import { createUser, toProfile } from '../auth/users.js';
import type { Deps } from '../create-app.js';
import { users } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { EvalInput, LoginInput, readBody, SignupInput } from './input.js';

const SESSION_DAYS = 7;
const DEMO_DAYS = 1;
const EVAL_DAYS = 30;

/** Public routes: the ways to get a session or a token. */
export function authRoutes({ db }: Deps) {
  const app = new Hono();

  app.post('/auth/signup', async (c) => {
    await rateLimit(db, `signup:ip:${clientIp(c)}`, 20, 60);
    const { password, ...input } = await readBody(c, SignupInput);
    const user = await createUser(db, { ...input, kind: 'registered', passwordHash: await hashPassword(password) });
    if (!user) throw new AppError('CONFLICT', 'That email already has an account. Try logging in.');
    await startSession(c, db, user.id, SESSION_DAYS);
    return c.json({ profile: toProfile(user) }, 201);
  });

  app.post('/auth/login', async (c) => {
    const { email, password } = await readBody(c, LoginInput);
    await rateLimit(db, `login:ip:${clientIp(c)}`, 50, 15); // one caller trying many accounts
    await rateLimit(db, `login:email:${email}`, 20, 15); // many callers trying one account
    const [user] = await db.select().from(users).where(eq(users.email, email));
    const correct = await verifyPassword(password, user?.passwordHash);
    // One message for both cases, so it does not reveal whether the email exists.
    if (!user || !correct) throw new AppError('UNAUTHORIZED', 'Wrong email or password.');
    await startSession(c, db, user.id, SESSION_DAYS);
    return c.json({ profile: toProfile(user) });
  });

  app.post('/auth/logout', async (c) => {
    const session = await resolveToken(db, getCookie(c, SESSION_COOKIE));
    if (session) await revokeToken(db, { id: session.tokenId, userId: session.userId, kind: 'session' });
    clearSession(c);
    return c.json({ ok: true });
  });

  app.post('/auth/demo', async (c) => {
    await rateLimit(db, `demo:ip:${clientIp(c)}`, 30, 60);
    const user = await createUser(db, {
      kind: 'demo', name: 'Demo user', diet: 'veg', allergens: ['peanut'], budget: null,
      city: 'Bengaluru', address: 'Flat 101, Demo Residency, Bengaluru',
    });
    await startSession(c, db, user!.id, DEMO_DAYS);
    return c.json({ profile: toProfile(user!) }, 201);
  });

  // The contest's required contract: a profile goes in, a bearer token for a brand new user comes out.
  app.post('/eval/token', async (c) => {
    await rateLimit(db, `eval:ip:${clientIp(c)}`, 600, 60);
    const input = await readBody(c, EvalInput);
    const user = await createUser(db, {
      ...input, kind: 'eval', name: 'Eval user', address: `Flat 101, Test Residency, ${input.city}`,
    });
    const { token } = await issueToken(db, { userId: user!.id, kind: 'eval', days: EVAL_DAYS });
    return c.json({ token });
  });

  return app;
}
