import { Hono } from 'hono';
import { ZodError } from 'zod';
import { chatRoutes } from './agent/index.js';
import type { CommerceService } from './contract.js';
import type { Db } from './db/client.js';
import { AppError } from './lib/errors.js';
import { mcpRoutes } from './mcp/index.js';
import { apiRoutes } from './routes/index.js';
import { createCommerce } from './services/index.js';

export type Deps = { db: Db; commerce: CommerceService };

/** Builds the whole backend around a database, so tests can pass an in-memory one. */
export function createApp(db: Db, commerce: CommerceService = createCommerce(db)) {
  const deps: Deps = { db, commerce };
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json({ error: { code: err.code, message: err.message, details: err.details } }, err.status);
    }
    if (err instanceof ZodError) {
      return c.json({ error: { code: 'VALIDATION', message: 'Invalid input', details: { issues: err.issues } } }, 400);
    }
    console.error(err);
    return c.json({ error: { code: 'INTERNAL', message: 'Something went wrong' } }, 500);
  });

  app.get('/api/health', (c) => c.json({ ok: true }));
  app.route('/api/chat', chatRoutes(deps));
  app.route('/api', apiRoutes(deps));
  app.route('/mcp', mcpRoutes(deps));
  return app;
}
