import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Decorators (NestJS) need SWC; esbuild drops decorator metadata.
const plugins = [swc.vite({ module: { type: 'es6' } })];

export default defineConfig({
  plugins,
  test: {
    projects: [
      {
        plugins,
        test: {
          name: 'unit',
          include: ['src/**/*.spec.ts'],
          exclude: ['src/**/*.int.spec.ts'],
        },
      },
      {
        plugins,
        test: {
          name: 'integration',
          include: ['src/**/*.int.spec.ts'],
          // One Postgres 16 container per run; each test file gets its own database.
          globalSetup: ['src/testing/postgres.global-setup.ts'],
          testTimeout: 30_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
