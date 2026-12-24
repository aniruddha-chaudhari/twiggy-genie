import { Hono } from 'hono';
import type { Deps } from '../create-app.js';

/** Everything under /api except chat. T0 stub: ticket T2 adds the routes. */
export function apiRoutes(_deps: Deps) {
  return new Hono();
}
