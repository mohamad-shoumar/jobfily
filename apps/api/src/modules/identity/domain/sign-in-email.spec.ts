import { describe, expect, it } from 'vitest';
import { escapeHtml, signInEmail } from './sign-in-email.js';

const LINK =
  'https://jobfily.example/sign-in/email#token=AbCdEfGhIjKlMnOpQrStUv.0123456789abcdefghijklmnopqrstuvwxyzABCDEFG';
const EXPIRES = new Date('2026-12-05T14:05:00Z');

describe('the sign-in email', () => {
  const email = signInEmail({ link: LINK, expiresAt: EXPIRES, validMinutes: 15 });

  it('has a plain subject', () => {
    expect(email.subject).toBe('Your Joblify sign-in link');
  });

  it('the text body: the link on its own line, how long it works, and to ignore it if not asked for', () => {
    expect(email.text).toBe(
      [
        'Sign in to Joblify with this link:',
        '',
        LINK,
        '',
        'It works once, for 15 minutes (until 2026-12-05 14:05 UTC).',
        '',
        "If you didn't ask for this, ignore this email. No one can sign in without the link.",
        '',
      ].join('\n'),
    );
  });

  it('the HTML body says the same, with the link as a link and as text, and nothing loaded from outside', () => {
    expect(email.html).toBe(
      [
        '<!doctype html>',
        '<html><body>',
        '<p>Sign in to Joblify with this link:</p>',
        `<p><a href="${LINK}">Sign in to Joblify</a></p>`,
        `<p>${LINK}</p>`,
        '<p>It works once, for 15 minutes (until 2026-12-05 14:05 UTC).</p>',
        '<p>If you didn&#39;t ask for this, ignore this email. No one can sign in without the link.</p>',
        '</body></html>',
        '',
      ].join('\n'),
    );
    expect(email.html).not.toMatch(/<img|src=|<script|<style|url\(/i);
  });

  it('a minute is one minute, and the time is the expiry in UTC to the minute', () => {
    const one = signInEmail({
      link: LINK,
      expiresAt: new Date('2027-01-09T03:04:59.999Z'),
      validMinutes: 1,
    });
    expect(one.text).toContain('It works once, for 1 minute (until 2027-01-09 03:04 UTC).');
    expect(one.html).toContain('It works once, for 1 minute (until 2027-01-09 03:04 UTC).');
  });

  it('the link is escaped in the HTML, so it can never become markup', () => {
    const odd = signInEmail({
      link: 'https://jobfily.example/x?a=1&b="2"<script>',
      expiresAt: EXPIRES,
      validMinutes: 15,
    });
    expect(odd.html).toContain(
      '<a href="https://jobfily.example/x?a=1&amp;b=&quot;2&quot;&lt;script&gt;">',
    );
    expect(odd.html).not.toContain('<script>');
  });
});

describe('escapeHtml', () => {
  it('escapes the five characters that matter in text and attributes', () => {
    expect(escapeHtml(`a&b<c>d"e'f`)).toBe('a&amp;b&lt;c&gt;d&quot;e&#39;f');
    expect(escapeHtml('&&')).toBe('&amp;&amp;');
    expect(escapeHtml('plain')).toBe('plain');
  });
});
