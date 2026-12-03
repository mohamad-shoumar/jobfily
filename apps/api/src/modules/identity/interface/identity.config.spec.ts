import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { ConfigError } from '../../../config/config.js';
import { loadIdentityConfig } from './identity.config.js';

const PRODUCTION = { NODE_ENV: 'production', PUBLIC_BASE_URL: 'https://app.example.com' };

const variablesOf = (env: Record<string, string>): string[] => {
  try {
    loadIdentityConfig(env);
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return (error as ConfigError).variables;
  }
  return [];
};

describe('loadIdentityConfig', () => {
  it('in development: the app on localhost:5173, plain http cookies, links logged, Google off', () => {
    expect(loadIdentityConfig({ NODE_ENV: 'development' })).toEqual({
      appOrigin: 'http://localhost:5173',
      secureCookies: false,
      mailSender: 'log',
      google: null,
    });
    expect(loadIdentityConfig({}).appOrigin).toBe('http://localhost:5173');
  });

  it('keeps only the origin of PUBLIC_BASE_URL and uses Secure cookies over https', () => {
    expect(
      loadIdentityConfig({ NODE_ENV: 'test', PUBLIC_BASE_URL: 'https://app.example.com/' }),
    ).toMatchObject({ appOrigin: 'https://app.example.com', secureCookies: true });
  });

  it('allows plain http only on this machine', () => {
    for (const url of ['http://localhost:5173', 'http://127.0.0.1:4173', 'http://[::1]:5173'])
      expect(loadIdentityConfig({ NODE_ENV: 'test', PUBLIC_BASE_URL: url }).secureCookies).toBe(
        false,
      );
    expect(variablesOf({ NODE_ENV: 'test', PUBLIC_BASE_URL: 'http://app.example.com' })).toEqual([
      'PUBLIC_BASE_URL',
    ]);
  });

  it.each([
    ['not a URL', 'app.example.com'],
    ['another scheme', 'ftp://app.example.com'],
    ['a path', 'https://app.example.com/jobfily'],
    ['a query', 'https://app.example.com/?x=1'],
    ['a fragment', 'https://app.example.com/#x'],
    ['a user and password', 'https://user:pass@app.example.com'],
  ])('refuses a PUBLIC_BASE_URL with %s', (_case, url) => {
    expect(variablesOf({ NODE_ENV: 'test', PUBLIC_BASE_URL: url })).toEqual(['PUBLIC_BASE_URL']);
  });

  describe('in production', () => {
    it('refuses to start with no mail sender, naming MAIL_SENDER (links are only logged in development)', () => {
      expect(variablesOf(PRODUCTION)).toEqual(['MAIL_SENDER']);
      expect(variablesOf({ ...PRODUCTION, MAIL_SENDER: 'log' })).toEqual(['MAIL_SENDER']);
    });

    it('needs PUBLIC_BASE_URL, over https', () => {
      expect(variablesOf({ NODE_ENV: 'production' })).toContain('PUBLIC_BASE_URL');
      expect(
        variablesOf({ NODE_ENV: 'production', PUBLIC_BASE_URL: 'http://localhost:5173' }),
      ).toContain('PUBLIC_BASE_URL');
    });
  });

  it('refuses an unknown mail sender', () => {
    expect(variablesOf({ NODE_ENV: 'development', MAIL_SENDER: 'smtp' })).toEqual(['MAIL_SENDER']);
  });

  it('turns Google sign-in on when both its client id and secret are set', () => {
    expect(
      loadIdentityConfig({
        NODE_ENV: 'test',
        GOOGLE_CLIENT_ID: 'client-123.apps.googleusercontent.com',
        GOOGLE_CLIENT_SECRET: 'test-secret',
      }).google,
    ).toEqual({ clientId: 'client-123.apps.googleusercontent.com', clientSecret: 'test-secret' });
  });

  it('refuses one of the two Google settings without the other, naming the missing one', () => {
    expect(variablesOf({ NODE_ENV: 'test', GOOGLE_CLIENT_ID: 'id' })).toEqual([
      'GOOGLE_CLIENT_SECRET',
    ]);
    expect(variablesOf({ NODE_ENV: 'test', GOOGLE_CLIENT_SECRET: 'secret' })).toEqual([
      'GOOGLE_CLIENT_ID',
    ]);
  });

  it('never puts a value in the error', () => {
    try {
      loadIdentityConfig({
        NODE_ENV: 'test',
        GOOGLE_CLIENT_SECRET: 'hunter2',
        PUBLIC_BASE_URL: 'x',
      });
      expect.unreachable();
    } catch (error) {
      const printed = `${inspect(error, { depth: null })} ${String(error)}`;
      expect(printed).toContain('GOOGLE_CLIENT_ID');
      expect(printed).not.toContain('hunter2');
    }
  });
});
