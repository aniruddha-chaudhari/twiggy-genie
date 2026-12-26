import { Hono } from 'hono';
import { requireAuth, type AuthEnv } from '../auth/middleware.js';
import type { Deps } from '../create-app.js';
import { readBody, searchQuery, uuidParam } from './input.js';
import { AddToCartInput, PlaceInput } from '../contract.js';

/**
 * Search, menus, cart changes and ordering over REST. Each route is one call to the commerce
 * service, the same one the MCP tools call, so every rule applies here too.
 */
export function commerceRoutes({ db, commerce }: Deps) {
  const app = new Hono<AuthEnv>();
  const auth = requireAuth(db);

  app.get('/restaurants', auth, async (c) =>
    c.json(await commerce.searchRestaurants(c.var.auth.userId, searchQuery(c))));
  app.get('/restaurants/:id/menu', auth, async (c) =>
    c.json(await commerce.getMenu(c.var.auth.userId, { restaurant_id: c.req.param('id'), query: c.req.query('query') })));

  app.post('/cart/items', auth, async (c) =>
    c.json(await commerce.addToCart(c.var.auth.userId, await readBody(c, AddToCartInput))));

  app.post('/orders/preview', auth, async (c) => c.json(await commerce.previewOrder(c.var.auth.userId)));
  // As over MCP: without a confirmation id from a preview, nothing is placed.
  app.post('/orders', auth, async (c) =>
    c.json(await commerce.placeOrder(c.var.auth.userId, await readBody(c, PlaceInput))));
  app.post('/orders/:id/cancel', auth, async (c) =>
    c.json(await commerce.cancelOrder(c.var.auth.userId, { order_id: uuidParam(c) })));

  return app;
}
