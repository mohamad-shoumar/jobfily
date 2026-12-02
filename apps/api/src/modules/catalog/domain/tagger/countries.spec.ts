import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { tagArrangement } from './arrangement.js';
import { tagCountries } from './countries.js';
import type { TaggerInput } from './types.js';

/**
 * Wall-clock guards hold in unit runs and CI. Under Stryker every statement is instrumented (a
 * 4,000-character location took 192 ms), so they step aside there; behaviour tests still run.
 */
const timed = it.skipIf(process.env.STRYKER_MUTATOR_WORKER !== undefined);

// Locations are real: evals/tagger/tune.json inputs (item number in the test name) or the
// 2026-11-28 bulk crawl.
const tag = (locationText: string | null, descriptionText = '') =>
  tagCountries({ title: 'Engineer', locationText, descriptionText });

describe('tagCountries', () => {
  it('gives the country of a city and its country ("London, UK" is GB)', () => {
    expect(tag('London, UK')).toEqual({ value: ['GB'], evidence: 'London, UK' });
  });

  it('gives the country of a bare city the tables know (tune 7)', () => {
    expect(tag('Tel Aviv')).toEqual({ value: ['IL'], evidence: 'Tel Aviv' });
  });

  it('gives every country of several places, quoting from the first to the last (tune 148)', () => {
    expect(tag('Paris / Amsterdam / Munich / London / Berlin')).toEqual({
      value: ['FR', 'NL', 'DE', 'GB'],
      evidence: 'Paris / Amsterdam / Munich / London / Berlin',
    });
  });

  it('reads "Remote - US" as the US and quotes only the place', () => {
    expect(tag('Remote - US')).toEqual({ value: ['US'], evidence: 'US' });
  });

  it('gives ["*"] for "Worldwide", "Global" or "Anywhere" on its own (decision 11)', () => {
    expect(tag('Home based - Worldwide')).toEqual({ value: ['*'], evidence: 'Worldwide' });
    expect(tag('Remote, Global')).toEqual({ value: ['*'], evidence: 'Global' });
  });

  it('gives the country, not ["*"], for "Anywhere in the United States" and "India (Anywhere)"', () => {
    expect(tag('Anywhere in the United States').value).toEqual(['US']);
    expect(tag('India (Anywhere)').value).toEqual(['IN']);
  });

  it('gives not_stated for a region with no country list ("Remote - EMEA", "Europe")', () => {
    for (const text of ['Remote - EMEA', 'Europe', 'Remote (Europe) / Europe / Amsterdam']) {
      expect(tag(text), text).toEqual({ value: 'not_stated', evidence: null });
    }
  });

  it('keeps the country when a region only narrows it ("Remote, Germany, EMEA")', () => {
    expect(tag('Remote, Germany, EMEA')).toEqual({ value: ['DE'], evidence: 'Germany' });
  });

  it('gives not_stated for a bare "Remote", "N/A", no location, or a town it does not know', () => {
    for (const text of ['Remote', 'Hybrid', 'N/A', null, 'Rijeka']) {
      expect(tag(text), String(text)).toEqual({ value: 'not_stated', evidence: null });
    }
  });

  it('does not read countries out of the description when the location names one (tune 52)', () => {
    expect(tag('Thailand', 'This is a remote role . We hire globally').value).toEqual(['TH']);
  });

  timed('tags a 200 KB location in under 100 ms', () => {
    // Fastest of three: backtracking is slow every time, a garbage-collection pause once.
    const locationText = 'London, UK / Remote - US; '.repeat(8000);
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const started = performance.now();
      expect(tag(locationText).value).toEqual(['GB', 'US']);
      best = Math.min(best, performance.now() - started);
    }
    expect(best).toBeLessThan(100);
  });
});

describe('arrangement and countries on every tune.json posting', () => {
  // Found by walking up, so the test also runs from Stryker's sandbox copy.
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(dir, 'evals/tagger/tune.json')) && dirname(dir) !== dir)
    dir = dirname(dir);
  const tune = JSON.parse(readFileSync(join(dir, 'evals/tagger/tune.json'), 'utf8')) as {
    input: TaggerInput;
  }[];

  it('quotes words found in the posting, or says not_stated with no words', () => {
    const fold = (s: string) => s.toLowerCase().replace(/\s+/g, ' ');
    for (const { input } of tune) {
      const fields = fold(
        [input.title, input.locationText ?? '', input.descriptionText].join('\n'),
      );
      for (const result of [tagArrangement(input), tagCountries(input)]) {
        if (result.value === 'not_stated') expect(result.evidence).toBeNull();
        else expect(fields).toContain(fold(result.evidence!));
      }
    }
    expect(tune.length).toBeGreaterThan(200);
  });
});
