// Local API server. The web app runs separately with `pnpm dev:web`.
import { serve } from '@hono/node-server';
import app from '../src/index.js';

const port = Number(process.env.PORT ?? 3000);
serve({ fetch: app.fetch, port }, () => console.log(`API on http://localhost:${port}`));
