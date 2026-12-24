// The production app, connected to Postgres. Used by api/index.ts on Vercel and by scripts/dev.ts locally.
import { Hono } from 'hono';
import { createApp } from './create-app.js';
import { connect } from './db/client.js';

const app = new Hono();
app.route('/', createApp(connect().db));
export default app;
