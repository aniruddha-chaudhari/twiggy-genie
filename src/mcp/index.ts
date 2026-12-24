import { createMcpHandler } from '@modelcontextprotocol/server';
import { Hono } from 'hono';
import { bearer, resolveToken } from '../auth/tokens.js';
import type { Deps } from '../create-app.js';
import { createMcpServer } from './server.js';

/** /mcp: check the token, then let the SDK speak the protocol. */
export function mcpRoutes({ db, commerce }: Deps) {
  const routes = new Hono();

  routes.all('/', async (c) => {
    const token = bearer(c.req.header('authorization'));
    const auth = await resolveToken(db, token);
    if (!auth) {
      c.header('WWW-Authenticate', `Bearer realm="twiggy-genie"${token ? ', error="invalid_token"' : ''}`);
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'A valid bearer token is required', details: {} } }, 401);
    }
    // Stateless: each request gets its own server, tied to the token's user. Nothing is kept between
    // requests, so any serverless instance can answer. 'stateless' also serves 2025-era clients.
    const handler = createMcpHandler(() => createMcpServer(commerce, auth.userId), { legacy: 'stateless' });
    return handler.fetch(c.req.raw);
  });

  return routes;
}
