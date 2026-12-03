import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The api's address; the e2e setup points it at the api it starts.
const api = process.env.JOBFILY_API_URL ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  // `vite preview` uses the same proxy. In production the web server routes the same paths: /api to
  // the api without its prefix, and the two OAuth well-known paths to the api as they are, so MCP
  // clients find the authorization server at the app's origin (ADR 014).
  server: {
    proxy: {
      '/api': { target: api, rewrite: (p) => p.replace(/^\/api/, '') },
      '/.well-known/oauth-authorization-server': { target: api },
      '/.well-known/oauth-protected-resource': { target: api },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['src/test-setup.ts'],
    include: ['src/**/*.spec.{ts,tsx}'],
  },
});
