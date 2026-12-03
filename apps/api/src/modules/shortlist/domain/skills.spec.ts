import { describe, expect, it } from 'vitest';
import { resolveSkills } from './skills.js';

describe("your skills, as the catalog's registry names them", () => {
  it('a name or alias, in any case, reads as its canonical name, each once', () => {
    expect(resolveSkills(['Golang', 'go', ' Postgres ', 'REACT'])).toEqual({
      known: ['go', 'postgresql', 'react'],
      unknown: [],
    });
  });

  it('names the registry does not know, or has retired, are returned as unknown', () => {
    expect(resolveSkills(['go', 'cobol-on-cogs', 'jira'])).toEqual({
      known: ['go'],
      unknown: ['cobol-on-cogs', 'jira'],
    });
  });

  it('no skills, no bits set', () => {
    expect(resolveSkills([])).toEqual({ known: [], unknown: [] });
  });
});
