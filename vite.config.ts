import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { mockApi } from './web/mocks/server.js';

// Builds into public/, which Vercel serves next to the API.
export default defineConfig(({ mode }) => ({
  root: 'web',
  publicDir: 'static',
  plugins: [react(), mode === 'mock' && mockApi()], // `pnpm dev:mock` answers /api without a backend
  build: { outDir: '../public', emptyOutDir: true },
  server: { proxy: { '/api': 'http://localhost:3000', '/mcp': 'http://localhost:3000' } },
}));
