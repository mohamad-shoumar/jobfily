import { z } from 'zod';

/**
 * Zod builds a faster parser with `new Function` when it may, and tests whether it may by trying.
 * Under the app's CSP (no 'unsafe-eval', deploy/Caddyfile) that test is blocked and reported as a
 * violation. Jitless parses the same way without building code, and skips the test. Imported first in
 * main.tsx, before anything parses.
 */
z.config({ jitless: true });
