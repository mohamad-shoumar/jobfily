// First, as in main.tsx: zod decides whether to build code when a schema is made, not when it parses.
import './no-eval';
import { AuthOptions } from '@jobfily/shared';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';

const original = globalThis.Function;
afterEach(() => {
  globalThis.Function = original;
});

describe('the web app runs under a CSP without unsafe-eval (deploy/Caddyfile)', () => {
  it('parsing an api answer with zod builds no code at run time, not even to test whether it may', () => {
    let built = 0;
    globalThis.Function = new Proxy(original, {
      construct(target, args, newTarget) {
        built += 1;
        return Reflect.construct(target, args, newTarget) as object;
      },
      apply(target, self, args) {
        built += 1;
        return Reflect.apply(target, self, args) as unknown;
      },
    });

    expect(AuthOptions.parse({ google: true })).toEqual({ google: true });
    expect(built).toBe(0);
  });

  it('main.tsx loads that setting before any other module, so it is in force before any schema is made', () => {
    const main = readFileSync('src/main.tsx', 'utf8');
    expect(main.split('\n').find((line) => line.startsWith('import '))).toBe("import './no-eval';");
  });
});
