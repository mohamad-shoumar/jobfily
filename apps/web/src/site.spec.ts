import { describe, expect, it } from 'vitest';
import { siteFacts } from './site';

describe('the deploy facts the pages show, from build-time values (VITE_*)', () => {
  it('with nothing set, the pages say they are not filled in, use the placeholder contact, and link no source code', () => {
    expect(siteFacts({})).toEqual({
      hosting: null,
      mailProvider: null,
      privacyContact: 'privacy@jobfily.example',
      sourceCodeUrl: null,
    });
  });

  it('an empty or blank value counts as not set, as a build passes an unset build argument as empty', () => {
    expect(
      siteFacts({
        VITE_HOSTING: '',
        VITE_MAIL_PROVIDER: '   ',
        VITE_PRIVACY_CONTACT: '',
        VITE_SOURCE_CODE_URL: ' ',
      }),
    ).toEqual(siteFacts({}));
  });

  it('takes each value that is set, trimmed', () => {
    expect(
      siteFacts({
        VITE_HOSTING: ' Example Cloud, Frankfurt (EU) ',
        VITE_MAIL_PROVIDER: 'Example Mail',
        VITE_PRIVACY_CONTACT: 'help@jobfily.example',
        VITE_SOURCE_CODE_URL: 'https://code.jobfily.example/jobfily',
      }),
    ).toEqual({
      hosting: 'Example Cloud, Frankfurt (EU)',
      mailProvider: 'Example Mail',
      privacyContact: 'help@jobfily.example',
      sourceCodeUrl: 'https://code.jobfily.example/jobfily',
    });
  });

  it('links source code only at an https address: anything else is not linked at all', () => {
    for (const bad of ['javascript:alert(1)', 'http://code.jobfily.example', 'not a url'])
      expect(siteFacts({ VITE_SOURCE_CODE_URL: bad }).sourceCodeUrl, bad).toBeNull();
  });

  it('a contact that is not an email address falls back to the placeholder, so the mailto link stays one', () => {
    expect(siteFacts({ VITE_PRIVACY_CONTACT: 'write to us' }).privacyContact).toBe(
      'privacy@jobfily.example',
    );
  });
});
