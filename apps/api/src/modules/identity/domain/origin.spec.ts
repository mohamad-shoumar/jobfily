import { describe, expect, it } from 'vitest';
import { changesState, sameOrigin } from './origin.js';

const APP = 'https://app.example.com';

describe('CSRF: a state-changing request must come from the app itself', () => {
  it.each(['GET', 'HEAD', 'OPTIONS', 'get'])('%s does not change state', (method) => {
    expect(changesState(method)).toBe(false);
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'delete'])('%s changes state', (method) => {
    expect(changesState(method)).toBe(true);
  });

  it("passes a request whose Origin is the app's", () => {
    expect(sameOrigin(APP, APP)).toBe(true);
  });

  it.each([
    ['no Origin', undefined],
    ['an empty Origin', ''],
    ['Origin "null" (sandboxed page, file:// or a redirect)', 'null'],
    ['another site', 'https://evil.example'],
    ['plain http to the same host', 'http://app.example.com'],
    ['another port', 'https://app.example.com:8443'],
    ['a look-alike subdomain', 'https://app.example.com.evil.example'],
    ['a trailing slash', 'https://app.example.com/'],
    ['two Origin headers', ['https://app.example.com', 'https://app.example.com']],
  ])('refuses %s', (_case, origin) => {
    expect(sameOrigin(origin as string | string[] | undefined, APP)).toBe(false);
  });
});
