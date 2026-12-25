import { describe, expect, it } from 'vitest';
import { isOwner, parseOwnerEmails } from './owners.js';

describe('the site owners (OWNER_EMAILS)', () => {
  it('a listed address is an owner, whatever its case or spaces', () => {
    const owners = parseOwnerEmails('sam@jobfily.example')!;
    expect(isOwner('sam@jobfily.example', owners)).toBe(true);
    expect(isOwner(' SAM@jobfily.example', owners)).toBe(true);
  });

  it('an address not listed, or one that only looks like it, is not', () => {
    const owners = parseOwnerEmails('sam@jobfily.example')!;
    expect(isOwner('alex@jobfily.example', owners)).toBe(false);
    expect(isOwner('sam@jobfily.example.evil.example', owners)).toBe(false);
    expect(isOwner('sam+x@jobfily.example', owners)).toBe(false);
    expect(isOwner('', owners)).toBe(false);
  });

  it('with no owners listed, nobody is one', () => {
    expect(isOwner('sam@jobfily.example', parseOwnerEmails(undefined)!)).toBe(false);
    expect(isOwner('sam@jobfily.example', parseOwnerEmails('')!)).toBe(false);
  });

  it('a list with one entry that is not an address is refused whole (null), not read in part', () => {
    expect(parseOwnerEmails('sam@jobfily.example, nobody')).toBeNull();
    expect(parseOwnerEmails('sam@jobfily.example alex@jobfily.example')).toBeNull();
  });
});
