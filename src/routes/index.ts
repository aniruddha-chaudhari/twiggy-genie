import { Hono } from 'hono';
import type { Deps } from '../create-app.js';
import { accountRoutes } from './account.js';
import { authRoutes } from './auth.js';
import { commerceRoutes } from './commerce.js';
import { orderRoutes } from './orders.js';

/** Everything under /api except chat. */
export function apiRoutes(deps: Deps) {
  return new Hono()
    .route('/', authRoutes(deps))
    .route('/', accountRoutes(deps))
    .route('/', orderRoutes(deps))
    .route('/', commerceRoutes(deps));
}
