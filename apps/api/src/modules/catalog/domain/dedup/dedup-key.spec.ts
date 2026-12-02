import { describe, expect, it } from 'vitest';
import { dedupKey } from './dedup-key.js';

// Each case is quoted from real postings in the 2026-11-28 fetch (board named). Where no single
// board has the exact pair, the test says so and uses the real strings from two boards.

describe('dedupKey', () => {
  it('London and Berlin Backend Engineer get different dedup keys', () => {
    // No single board lists plain "Backend Engineer" in both cities; the titles and locations are
    // reteam's (London) and qontext's (Berlin) Ashby postings, put under one company.
    expect(
      dedupKey({ company: 'Acme', title: 'Backend Engineer', locationText: 'London' }),
    ).not.toBe(dedupKey({ company: 'Acme', title: 'Backend Engineer', locationText: 'Berlin' }));
    // stripe posts this title in both cities.
    const title = 'Staff Security Engineer, Abuse Control';
    expect(dedupKey({ company: 'Stripe', title, locationText: 'London' })).not.toBe(
      dedupKey({ company: 'Stripe', title, locationText: 'Berlin' }),
    );
  });

  it('the same title with and without (m/w/d) in one city gets one key', () => {
    // helsing lists both in Munich.
    const title = 'Front Office Coordinator / Guest Service Agent';
    expect(
      dedupKey({ company: 'Helsing', title: `${title} (m/w/d)`, locationText: 'Munich' }),
    ).toBe(dedupKey({ company: 'Helsing', title, locationText: 'Munich' }));
    // caronsale posts "Senior Backend Engineer (m/w/d)" in Berlin and in Munich: two openings.
    expect(
      dedupKey({
        company: 'CarOnSale',
        title: 'Senior Backend Engineer (m/w/d)',
        locationText: 'Munich, Germany',
      }),
    ).not.toBe(
      dedupKey({
        company: 'CarOnSale',
        title: 'Senior Backend Engineer (m/w/d)',
        locationText: 'Berlin, Germany',
      }),
    );
  });

  it('Senior and plain titles get different keys', () => {
    // cloudflare lists both, both at "Hybrid".
    expect(
      dedupKey({ company: 'Cloudflare', title: 'Senior Network Engineer', locationText: 'Hybrid' }),
    ).not.toBe(
      dedupKey({ company: 'Cloudflare', title: 'Network Engineer', locationText: 'Hybrid' }),
    );
  });

  it('"Remote" and "Remote - US" get different keys', () => {
    // thatgamecompany's "Senior Machine Learning Engineer" is "Remote - US"; alt's is "Remote".
    const title = 'Senior Machine Learning Engineer';
    expect(dedupKey({ company: 'Acme', title, locationText: 'Remote' })).not.toBe(
      dedupKey({ company: 'Acme', title, locationText: 'Remote - US' }),
    );
  });

  it('"New York, NY" and "New York City" get one key: one city, two spellings', () => {
    // pelago and secureframe write "New York, NY", legora and miter "New York City", for
    // "Engineering Manager". The same company posting the same title in both spellings is one
    // opening listed twice, not two offices.
    const title = 'Engineering Manager';
    expect(dedupKey({ company: 'Acme', title, locationText: 'New York, NY' })).toBe(
      dedupKey({ company: 'Acme', title, locationText: 'New York City' }),
    );
  });

  it('a company name with and without its legal form gets one key', () => {
    expect(
      dedupKey({
        company: 'Gotion, Inc.',
        title: 'Sales Director',
        locationText: 'Göttingen, Germany',
      }),
    ).toBe(
      dedupKey({
        company: 'Gotion',
        title: 'Sales Director (m/f/d)',
        locationText: 'Göttingen, Germany',
      }),
    ); // gotion
  });

  it('two companies with the same title and place get different keys', () => {
    expect(
      dedupKey({ company: 'Outpostnow', title: 'Backend Engineer', locationText: 'London' }),
    ).not.toBe(dedupKey({ company: 'reteam', title: 'Backend Engineer', locationText: 'London' }));
  });

  it('joins company, title and place with "|"', () => {
    expect(
      dedupKey({
        company: 'Trade Republic Bank',
        title: 'Backend Engineer (Berlin)',
        locationText: 'Berlin',
      }),
    ).toBe('trade republic bank|backend engineer|berlin');
    expect(
      dedupKey({ company: 'Alt', title: 'Senior Machine Learning Engineer', locationText: null }),
    ).toBe('alt|senior machine learning engineer|');
  });
});
