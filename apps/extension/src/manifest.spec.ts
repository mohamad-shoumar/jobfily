import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { EXTENSION_ID } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import { buildSettings, manifest, originOf, PUBLIC_KEY } from './manifest';

const built = (env: Record<string, string>) => manifest(buildSettings(env, '1.2.3'));

describe('the manifest', () => {
  it('has the key whose id the web app sends its messages to', () => {
    // Chrome's rule: the first 16 bytes of the key's SHA-256, each hex digit written as a to p.
    const hex = createHash('sha256').update(Buffer.from(PUBLIC_KEY, 'base64')).digest('hex');
    const id = [...hex.slice(0, 32)]
      .map((digit) => String.fromCharCode('a'.charCodeAt(0) + parseInt(digit, 16)))
      .join('');
    expect(id).toBe(EXTENSION_ID);
  });

  it("lets only the Jobfily origin's pages message the extension, and reads the origin back", () => {
    const m = built({ JOBFILY_ORIGIN: 'https://jobfily.example' });
    expect(m.externally_connectable).toEqual({ matches: ['https://jobfily.example/*'] });
    expect(originOf(m)).toBe('https://jobfily.example');
    expect(originOf(built({}))).toBe('http://localhost:5173');
  });

  it('may read Jobfily and the four job sites; any other site is asked for when it is needed', () => {
    const m = built({ JOBFILY_ORIGIN: 'https://jobfily.example' });
    expect(m.host_permissions).toEqual([
      'https://jobfily.example/*',
      'https://*.greenhouse.io/*',
      'https://jobs.lever.co/*',
      'https://jobs.eu.lever.co/*',
      'https://jobs.ashbyhq.com/*',
      'https://apply.workable.com/*',
    ]);
    expect(m.optional_host_permissions).toEqual(['https://*/*']);
  });

  it('asks only for permissions Chrome does not word as reading the browsing history', () => {
    expect(built({}).permissions).toEqual(['storage', 'scripting', 'notifications', 'alarms']);
  });

  it('has an icon for the toolbar and for notifications, each in its own size', () => {
    for (const [size, icon] of Object.entries(built({}).icons)) {
      const png = readFileSync(new URL(`../${icon}`, import.meta.url));
      // A PNG's width and height are two numbers at byte 16.
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([Number(size), Number(size)]);
    }
  });

  it('adds test hosts only when the build names them', () => {
    const m = built({ JOBFILY_EXTRA_HOSTS: 'http://127.0.0.1/*, http://localhost/*' });
    expect(m.host_permissions.slice(-2)).toEqual(['http://127.0.0.1/*', 'http://localhost/*']);
  });

  it.each([
    'http://jobfily.example',
    'https://jobfily.example/app',
    'https://*',
    'jobfily.example',
  ])('refuses to build for %s: not an https origin or this computer', (origin) => {
    expect(() => built({ JOBFILY_ORIGIN: origin })).toThrow(/JOBFILY_ORIGIN/);
  });
});
