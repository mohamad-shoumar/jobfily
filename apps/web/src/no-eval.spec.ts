import { AuthOptions } from '@jobfily/shared';
import { afterEach, describe, expect, it } from 'vitest';
import './no-eval';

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
});
