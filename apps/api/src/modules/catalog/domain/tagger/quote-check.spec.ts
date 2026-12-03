import { describe, expect, it } from 'vitest';
import posting from './__fixtures__/ios-developer-proto-town.json' with { type: 'json' };
import { backsLevel, backsYears, checkSkill, checkTag, quotedIn } from './quote-check.js';
import type { TaggerInput } from './types.js';

// A real Ashby posting (proto-town, iOS Developer), so every quote is checked against real text.
const input: TaggerInput = {
  title: posting.title,
  locationText: posting.locationText,
  descriptionText: posting.descriptionText,
};

describe('quotedIn: a quote counts only as whole words of the posting', () => {
  it('words from the title, the location or the description count', () => {
    expect(quotedIn('iOS Developer', input)).toBe(true);
    expect(quotedIn('Lockhart', input)).toBe(true);
    expect(quotedIn('3+ years of native iOS development', input)).toBe(true);
  });

  it('case and runs of spaces never matter', () => {
    expect(quotedIn('ios   DEVELOPER', input)).toBe(true);
  });

  it('words the posting does not hold are refused', () => {
    expect(quotedIn('Senior Backend Engineer', input)).toBe(false);
  });

  it('a quote that cuts a word in two is refused ("OS Develop" is not "iOS Developer")', () => {
    expect(quotedIn('OS Develop', input)).toBe(false);
  });

  it('one character, punctuation only, blank or a non-string decides nothing', () => {
    for (const quote of ['S', '+', '.)', '', '   ', null, undefined, 3]) {
      expect(quotedIn(quote, input)).toBe(false);
    }
  });

  it('a posting with no location still checks its other fields', () => {
    expect(quotedIn('iOS Developer', { ...input, locationText: null })).toBe(true);
    expect(quotedIn('Lockhart', { ...input, locationText: null })).toBe(false);
  });
});

describe('checkTag: a tag is accepted only with a quote that backs it', () => {
  it('a role quoted from the title is accepted', () => {
    expect(checkTag('role', { value: 'mobile', evidence: 'iOS Developer' }, input)).toBe(true);
  });

  it('a role whose quote is not in the posting is refused', () => {
    expect(checkTag('role', { value: 'backend', evidence: 'Backend Engineer' }, input)).toBe(false);
  });

  it('not_stated is accepted only with null evidence', () => {
    expect(checkTag('arrangement', { value: 'not_stated', evidence: null }, input)).toBe(true);
    expect(checkTag('arrangement', { value: 'not_stated', evidence: 'Lockhart' }, input)).toBe(
      false,
    );
  });

  it('a value with no quote, or a missing value, is refused', () => {
    expect(checkTag('arrangement', { value: 'remote', evidence: null }, input)).toBe(false);
    expect(checkTag('arrangement', { evidence: 'Lockhart' }, input)).toBe(false);
    expect(checkTag('arrangement', { value: null, evidence: 'Lockhart' }, input)).toBe(false);
  });

  it('anything that is not a tag object is refused', () => {
    for (const tag of [null, undefined, 'mobile', 3, []]) {
      expect(checkTag('role', tag, input)).toBe(false);
    }
  });

  it('years must name their number in the quote (3 is backed, 5 is not)', () => {
    const quote = '3+ years of native iOS development';
    expect(checkTag('yearsMin', { value: 3, evidence: quote }, input)).toBe(true);
    expect(checkTag('yearsMin', { value: 5, evidence: quote }, input)).toBe(false);
  });

  it('years that are not a whole number are refused', () => {
    const quote = '3+ years of native iOS development';
    expect(checkTag('yearsMin', { value: 3.5, evidence: quote }, input)).toBe(false);
    expect(checkTag('yearsMin', { value: '3', evidence: quote }, input)).toBe(false);
  });

  it('level needs a level word or a years figure in its quote', () => {
    expect(
      checkTag('level', { value: 'mid', evidence: '3+ years of native iOS development' }, input),
    ).toBe(true);
    expect(checkTag('level', { value: 'senior', evidence: 'iOS Developer' }, input)).toBe(false);
  });

  it('countries are checked as a quote of the location words', () => {
    expect(checkTag('countries', { value: ['US'], evidence: 'Lockhart' }, input)).toBe(true);
    expect(checkTag('countries', { value: ['US'], evidence: 'Lockhart, TX' }, input)).toBe(false);
  });
});

describe('checkSkill: a skill is accepted only when its quote names it', () => {
  it('a quote naming the skill is accepted', () => {
    expect(checkSkill('swift', 'Strong Swift', input)).toBe(true);
  });

  it('one quote may name several skills, and backs each of them', () => {
    expect(checkSkill('supabase', 'Firebase/Supabase', input)).toBe(true);
    expect(checkSkill('firebase', 'Firebase/Supabase', input)).toBe(true);
  });

  it('a quote from the posting that names another skill is refused', () => {
    expect(checkSkill('kubernetes', 'Strong Swift', input)).toBe(false);
  });

  it('a quote naming the skill but not found in the posting is refused', () => {
    expect(checkSkill('swift', 'Swift and Kotlin', input)).toBe(false);
  });

  it('a skill with no quote is refused', () => {
    expect(checkSkill('swift', null, input)).toBe(false);
  });
});

describe('quote check word lists (mutation guards)', () => {
  it('a quote with spaces around it still counts', () => {
    expect(quotedIn('  iOS Developer ', input)).toBe(true);
  });

  it('a quote that starts one letter into a word is refused', () => {
    expect(quotedIn('OS Developer', input)).toBe(false);
  });

  it('every level word of LABELLING.md backs a level', () => {
    const words = [
      ...['intern', 'internship', 'co-op', 'trainee', 'apprentice', 'apprenticeship'],
      ...['working student', 'graduate', 'new grad', 'entry level', 'junior', 'jr', 'associate'],
      ...['externship', 'engineer i', 'developer i'],
      ...['mid', 'intermediate', 'medior', 'pleno', 'ii', 'iii'],
      ...['senior', 'sênior', 'sr', 'lead', 'architect', 'iv', 'v'],
      ...['staff', 'principal', 'distinguished', 'fellow', 'head of', 'director'],
      ...['vp', 'svp', 'evp', 'vice president'],
    ];
    for (const word of words) expect(backsLevel(`the ${word} role`), word).toBe(true);
    expect(backsLevel('the engineer is great')).toBe(false);
  });

  it('every number from zero to thirty, in words, backs its years', () => {
    const ones = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
    const teens = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen'];
    const moreTeens = ['fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
    const words = [
      ...ones,
      ...teens,
      ...moreTeens,
      'twenty',
      ...ones.slice(1).map((one) => `twenty-${one}`),
      'thirty',
    ];
    words.forEach((word, n) => {
      expect(backsYears(n, `${word} years of experience`), word).toBe(true);
      expect(backsLevel(`${word} years of experience`), word).toBe(true);
    });
  });

  it('a number past thirty in words is not read, and does not throw', () => {
    expect(backsYears(31, 'thirty-one years')).toBe(false);
  });

  it('months count only for zero years', () => {
    expect(backsYears(0, 'six months of experience')).toBe(true);
    expect(backsYears(2, 'six months of experience')).toBe(false);
  });

  it('digits inside a longer number are not the years', () => {
    expect(backsYears(5, 'since 2015')).toBe(false);
    expect(backsYears(5, '5+ years')).toBe(true);
  });
});
