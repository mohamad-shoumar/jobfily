import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The api's address; the e2e setup points it at the api it starts.
const api = process.env.JOBFILY_API_URL ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  // `vite preview` uses the same proxy.
  server: {
    proxy: { '/api': { target: api, rewrite: (p) => p.replace(/^\/api/, '') } },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['src/test-setup.ts'],
    include: ['src/**/*.spec.{ts,tsx}'],
  },
});
