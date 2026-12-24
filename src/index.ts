// Entry file for Vercel, which serves the default export.
import { Hono } from 'hono';
import { createApp } from './create-app.js';
import { connect } from './db/client.js';

const app = new Hono();
app.route('/', createApp(connect().db));
export default app;
