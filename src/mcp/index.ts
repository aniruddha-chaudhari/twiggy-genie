import { Hono } from 'hono';
import type { Deps } from '../create-app.js';

/** /mcp. T0 stub: ticket T3 adds the server. */
export function mcpRoutes(_deps: Deps) {
  return new Hono();
}
