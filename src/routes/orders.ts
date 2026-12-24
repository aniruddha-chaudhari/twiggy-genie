import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { requireAuth, type AuthEnv } from '../auth/middleware.js';
import type { Order } from '../contract.js';
import type { Deps } from '../create-app.js';
import { uuidParam } from './input.js';

/** Vercel cuts a response off at 300 s, so the stream ends first and the browser reconnects. */
export const STREAM_TIMING = { pollMs: 1000, maxMs: 280_000 };

const isFinal = (order: Order) => order.status === 'DELIVERED' || order.status === 'CANCELLED';

/** Read-only views of the cart and orders. Changes go through the tools, where the rules are checked. */
export function orderRoutes({ db, commerce }: Deps, timing = STREAM_TIMING) {
  const app = new Hono<AuthEnv>();
  const auth = requireAuth(db);

  app.get('/cart', auth, async (c) => c.json(await commerce.viewCart(c.var.auth.userId)));
  app.get('/orders', auth, async (c) => c.json({ orders: await commerce.listOrders(c.var.auth.userId) }));
  app.get('/orders/:id', auth, async (c) =>
    c.json(await commerce.trackOrder(c.var.auth.userId, { order_id: uuidParam(c) })));

  app.get('/orders/:id/events', auth, async (c) => {
    const { userId } = c.var.auth;
    const order_id = uuidParam(c);
    // Read once before streaming, so an unknown order is a normal 404.
    let { order } = await commerce.trackOrder(userId, { order_id });

    // Browsers reconnect after every close. 204 tells one that already has the final status to stop.
    if (isFinal(order) && c.req.header('last-event-id') === order.status) return c.body(null, 204);

    return streamSSE(c, async (stream) => {
      const endAt = Date.now() + timing.maxMs;
      let sent: string | undefined;
      while (!stream.aborted) {
        if (order.status !== sent) {
          await stream.writeSSE({ event: 'order', id: order.status, data: JSON.stringify(order), retry: 1000 });
          sent = order.status;
        }
        if (isFinal(order) || Date.now() + timing.pollMs > endAt) return;
        await stream.sleep(timing.pollMs);
        ({ order } = await commerce.trackOrder(userId, { order_id }));
      }
    });
  });

  return app;
}
