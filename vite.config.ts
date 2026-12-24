import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Builds into public/, which Vercel serves next to the API.
export default defineConfig({
  root: 'web',
  publicDir: 'static',
  plugins: [react()],
  build: { outDir: '../public', emptyOutDir: true },
  server: { proxy: { '/api': 'http://localhost:3000', '/mcp': 'http://localhost:3000' } },
});
