import { Hono } from 'hono';
import type { Deps } from '../create-app.js';

/** /api/chat. T0 stub: ticket T4 adds the routes. */
export function chatRoutes(_deps: Deps) {
  return new Hono();
}
