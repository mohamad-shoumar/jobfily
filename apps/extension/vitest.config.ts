import { defineConfig } from 'vitest/config';

export default defineConfig({
  // The tests on saved copies of long real forms take seconds when the computer is busy.
  test: { testTimeout: 30_000 },
});
