import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.js';

const valid = { DATABASE_URL: 'postgres://u:p@localhost:5432/jobfily', NODE_ENV: 'test' };

describe('loadConfig', () => {
  it('refuses to start without DATABASE_URL and names the missing variable', () => {
    const { DATABASE_URL: _missing, ...env } = valid;
    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(/DATABASE_URL/);
  });

  it('names every bad variable at once, not only the first', () => {
    try {
      loadConfig({ PORT: 'eighty' });
      expect.unreachable('loadConfig accepted a config with no DATABASE_URL and a bad PORT');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).variables).toEqual(['DATABASE_URL', 'PORT']);
    }
  });

  it('refuses a DATABASE_URL that is not a Postgres URL', () => {
    expect(() => loadConfig({ ...valid, DATABASE_URL: 'mysql://x/y' })).toThrow(/DATABASE_URL/);
  });

  it('never puts the value of a variable in the error, only its name', () => {
    // The secret sits inside the bad value itself, so a leak of the rejected value would show it.
    expect.assertions(5);
    try {
      loadConfig({ DATABASE_URL: 'mysql://u:hunter2@x/y', PORT: 'eighty' });
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).variables).toEqual(['DATABASE_URL', 'PORT']);
      // What a crash at start prints: the inspected error, with its stack, cause and fields.
      const printed = `${inspect(error, { depth: null })} ${String(error)} ${JSON.stringify(error)}`;
      expect(printed).toContain('DATABASE_URL');
      expect(printed).not.toContain('hunter2');
      expect(printed).not.toContain('eighty');
    }
  });

  it('defaults PORT to 3000 and reads a given one as a number', () => {
    expect(loadConfig(valid).port).toBe(3000);
    expect(loadConfig({ ...valid, PORT: '8080' }).port).toBe(8080);
  });

  it('trusts no proxy by default, and reads how many proxies stand before the api', () => {
    expect(loadConfig(valid).trustProxyHops).toBe(0);
    expect(loadConfig({ ...valid, TRUST_PROXY_HOPS: '1' }).trustProxyHops).toBe(1);
    expect(() => loadConfig({ ...valid, TRUST_PROXY_HOPS: '-1' })).toThrow(/TRUST_PROXY_HOPS/);
    expect(() => loadConfig({ ...valid, TRUST_PROXY_HOPS: 'all' })).toThrow(/TRUST_PROXY_HOPS/);
  });

  it('listens on every interface unless LISTEN_HOST names one address, such as the loopback behind a proxy in the same container', () => {
    expect(loadConfig(valid).listenHost).toBeUndefined();
    expect(loadConfig({ ...valid, LISTEN_HOST: '127.0.0.1' }).listenHost).toBe('127.0.0.1');
    expect(loadConfig({ ...valid, LISTEN_HOST: '::1' }).listenHost).toBe('::1');
    expect(() => loadConfig({ ...valid, LISTEN_HOST: 'not an address' })).toThrow(/LISTEN_HOST/);
    expect(() => loadConfig({ ...valid, LISTEN_HOST: '' })).toThrow(/LISTEN_HOST/);
  });

  it("takes the extension's store id (VITE_EXTENSION_STORE_ID), blank as none, and refuses one in another shape", () => {
    expect(loadConfig(valid).extensionStoreId).toBeNull();
    expect(loadConfig({ ...valid, VITE_EXTENSION_STORE_ID: '' }).extensionStoreId).toBeNull();
    expect(
      loadConfig({ ...valid, VITE_EXTENSION_STORE_ID: ' abcdefghijklmnopabcdefghijklmnop ' })
        .extensionStoreId,
    ).toBe('abcdefghijklmnopabcdefghijklmnop');
    for (const bad of [
      'https://chromewebstore.google.com/detail/x',
      'ABCDEFGHIJKLMNOPABCDEFGHIJKLMNOP',
    ])
      expect(() => loadConfig({ ...valid, VITE_EXTENSION_STORE_ID: bad })).toThrow(
        /VITE_EXTENSION_STORE_ID/,
      );
  });
});
