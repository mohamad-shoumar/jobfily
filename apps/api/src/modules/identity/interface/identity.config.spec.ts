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
      mailSender: { kind: 'log' },
      google: null,
      owners: [],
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
    it('refuses to start with no mail sender, or the log sender, naming MAIL_SENDER (links are only logged in development)', () => {
      expect(variablesOf(PRODUCTION)).toEqual(['MAIL_SENDER']);
      expect(variablesOf({ ...PRODUCTION, MAIL_SENDER: 'log' })).toEqual(['MAIL_SENDER']);
    });

    it('starts with Resend, its key and the from address', () => {
      expect(
        loadIdentityConfig({
          ...PRODUCTION,
          MAIL_SENDER: 'resend',
          RESEND_API_KEY: 're_test_key',
          MAIL_FROM: 'Jobfily <sign-in@jobfily.example>',
        }).mailSender,
      ).toEqual({
        kind: 'resend',
        apiKey: 're_test_key',
        from: 'Jobfily <sign-in@jobfily.example>',
      });
    });

    it('with Resend, refuses to start naming whichever of its settings is missing', () => {
      const resend = { ...PRODUCTION, MAIL_SENDER: 'resend' };
      expect(variablesOf(resend)).toEqual(['MAIL_FROM', 'RESEND_API_KEY']);
      expect(variablesOf({ ...resend, MAIL_FROM: 'sign-in@jobfily.example' })).toEqual([
        'RESEND_API_KEY',
      ]);
      expect(variablesOf({ ...resend, RESEND_API_KEY: 're_test_key' })).toEqual(['MAIL_FROM']);
      expect(variablesOf({ ...resend, RESEND_API_KEY: '', MAIL_FROM: '' })).toEqual([
        'MAIL_FROM',
        'RESEND_API_KEY',
      ]);
    });

    it('needs PUBLIC_BASE_URL, over https', () => {
      expect(variablesOf({ NODE_ENV: 'production' })).toContain('PUBLIC_BASE_URL');
      expect(
        variablesOf({ NODE_ENV: 'production', PUBLIC_BASE_URL: 'http://localhost:5173' }),
      ).toContain('PUBLIC_BASE_URL');
    });
  });

  it('MAIL_FROM is an address, with or without a display name', () => {
    const resend = { NODE_ENV: 'test', MAIL_SENDER: 'resend', RESEND_API_KEY: 're_test_key' };
    for (const from of [
      'sign-in@jobfily.example',
      'Jobfily <sign-in@jobfily.example>',
      '"Jobfily sign-in" <sign-in@mail.jobfily.example>',
    ])
      expect(loadIdentityConfig({ ...resend, MAIL_FROM: from }).mailSender).toMatchObject({ from });
    for (const from of [
      'jobfily',
      'Jobfily <>',
      'Jobfily sign-in@jobfily.example',
      '<sign-in@jobfily>',
      'a@b@jobfily.example',
      'Jobfily <sign-in@jobfily.example> extra',
      'sign-in@jobfily.example\nBcc: x@example.com',
    ])
      expect(variablesOf({ ...resend, MAIL_FROM: from }), from).toEqual(['MAIL_FROM']);
  });

  it('Resend works outside production too, when asked for; without MAIL_SENDER the link is logged', () => {
    expect(
      loadIdentityConfig({
        NODE_ENV: 'development',
        MAIL_SENDER: 'resend',
        RESEND_API_KEY: 're_test_key',
        MAIL_FROM: 'sign-in@jobfily.example',
      }).mailSender.kind,
    ).toBe('resend');
    expect(loadIdentityConfig({ NODE_ENV: 'test' }).mailSender).toEqual({ kind: 'log' });
    expect(loadIdentityConfig({ NODE_ENV: 'test', MAIL_SENDER: 'log' }).mailSender).toEqual({
      kind: 'log',
    });
  });

  it('never puts the Resend key in the error', () => {
    try {
      loadIdentityConfig({ ...PRODUCTION, MAIL_SENDER: 'resend', RESEND_API_KEY: 're_hunter2' });
      expect.unreachable();
    } catch (error) {
      const printed = `${inspect(error, { depth: null })} ${String(error)}`;
      expect(printed).toContain('MAIL_FROM');
      expect(printed).not.toContain('re_hunter2');
    }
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

  it('reads an empty Google setting as not set, as a host that asks for every value may leave them blank', () => {
    expect(
      loadIdentityConfig({ NODE_ENV: 'test', GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '' })
        .google,
    ).toBeNull();
    expect(
      variablesOf({ NODE_ENV: 'test', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: '' }),
    ).toEqual(['GOOGLE_CLIENT_SECRET']);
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

  describe('OWNER_EMAILS: who may see the site stats', () => {
    it('reads addresses separated by commas, trimmed and lower case as users.email is, each once', () => {
      expect(
        loadIdentityConfig({
          NODE_ENV: 'test',
          OWNER_EMAILS: ' Sam@Jobfily.example , alex@jobfily.example,sam@jobfily.example',
        }).owners,
      ).toEqual(['sam@jobfily.example', 'alex@jobfily.example']);
    });

    it('unset, empty or only commas: nobody is an owner', () => {
      for (const value of [undefined, '', ' ', ',', ' , '])
        expect(loadIdentityConfig({ NODE_ENV: 'test', OWNER_EMAILS: value }).owners).toEqual([]);
    });

    it('refuses an entry that is not an address, naming OWNER_EMAILS and never the value', () => {
      for (const value of ['sam', 'sam@jobfily', 'sam@jobfily.example;alex@jobfily.example'])
        expect(variablesOf({ NODE_ENV: 'test', OWNER_EMAILS: value }), value).toEqual([
          'OWNER_EMAILS',
        ]);
      try {
        loadIdentityConfig({ NODE_ENV: 'test', OWNER_EMAILS: 'sam@jobfily.example, hunter2' });
        expect.unreachable();
      } catch (error) {
        const printed = `${inspect(error, { depth: null })} ${String(error)}`;
        expect(printed).toContain('OWNER_EMAILS');
        expect(printed).not.toContain('hunter2');
        expect(printed).not.toContain('sam@jobfily.example');
      }
    });
  });
});
