import { describe, expect, it } from 'vitest';
import { inboxFor, signInNotice, tokenFromHash } from './link';

const TOKEN = `${'a'.repeat(22)}.${'b'.repeat(43)}`;

describe('tokenFromHash: the email link carries its token in the fragment, which no server sees', () => {
  it('reads the token from "#token=..."', () => {
    expect(tokenFromHash(`#token=${TOKEN}`)).toBe(TOKEN);
  });

  it('is null with no fragment, another key, or a value that is not a link token', () => {
    expect(tokenFromHash('')).toBeNull();
    expect(tokenFromHash(`#other=${TOKEN}`)).toBeNull();
    expect(tokenFromHash('#token=not-a-token')).toBeNull();
    expect(tokenFromHash(`#token=${TOKEN}<script>`)).toBeNull();
  });
});

describe('signInNotice', () => {
  it('explains a Google sign-in that did not finish', () => {
    expect(signInNotice('?sign_in=failed')).toBe(
      'Google sign-in did not finish. Please try again.',
    );
  });

  it('says nothing otherwise', () => {
    expect(signInNotice('')).toBeNull();
    expect(signInNotice('?sign_in=other')).toBeNull();
  });
});

describe('inboxFor', () => {
  it('names the web inbox of a well-known provider', () => {
    expect(inboxFor('sam@gmail.com')).toEqual({ name: 'Gmail', url: 'https://mail.google.com/' });
    expect(inboxFor(' Sam@Outlook.com ')?.name).toBe('Outlook');
  });

  it('is null for any other domain', () => {
    expect(inboxFor('sam@jobfily.example')).toBeNull();
    expect(inboxFor('not an email')).toBeNull();
  });
});
