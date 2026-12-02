import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Stryker copies the package to a sandbox and runs only unit tests there.
// architecture.spec.ts lints from the repo root, which the sandbox doesn't have, so it is left out.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['src/**/*.spec.ts'],
    exclude: ['src/**/*.int.spec.ts', 'src/architecture.spec.ts'],
  },
});
