import { describe, expect, it } from 'vitest';
import fixture from './__fixtures__/tune-pairs.json' with { type: 'json' };
import { MAX_REQUISITION_IDS, requisitionIds } from './requisition.js';

// Real postings from the eval 5 tune split (__fixtures__/tune-pairs.json names each one). The
// formats read here are the ones found in that split: "Req ID: ...", "JR: ...", "Job ID: ..." and
// "(#21013-18-1)" in a description, and "(6842)" or "#3033" in a title. No other format is read
// until a real posting shows one.
const posting = (id: string, side: 'a' | 'b') => fixture.pairs.find((p) => p.id === id)![side];
const idsOf = (id: string, side: 'a' | 'b') =>
  requisitionIds(posting(id, side).title, posting(id, side).descriptionText);

describe('requisitionIds: the employer requisition numbers a posting states', () => {
  it('reads "Req ID: <id>" from a description (MongoDB)', () => {
    expect(idsOf('pair-011', 'a')).toEqual(['4273634028']);
    expect(idsOf('pair-011', 'b')).toEqual(['426224']);
  });

  it('reads "Req ID: R3288", letters first, in lower case (Mozilla, greenhouse/mozilla)', () => {
    // Trimmed from Mozilla's "Senior Software Engineer, OS Integration" (Remote Germany), tune pair-163.
    expect(
      requisitionIds(
        'Senior Software Engineer, OS Integration',
        'Group: D #LI-REMOTE Req ID: R3288 Hiring Ranges:',
      ),
    ).toEqual(['r3288']);
  });

  it('reads "JR: 2026-8145" from a description, the same in both DigitalOcean postings', () => {
    expect(idsOf('pair2-063', 'a')).toEqual(['2026-8145']);
    expect(idsOf('pair2-063', 'b')).toEqual(['2026-8145']);
  });

  it('reads "Job ID: TW9319", the same in both Twitch postings (Irvine and Seattle)', () => {
    expect(idsOf('pair-378', 'a')).toEqual(['tw9319']);
    expect(idsOf('pair-378', 'b')).toEqual(['tw9319']);
  });

  it('reads a bracketed "#" number of dash-joined parts in a description (Encora)', () => {
    expect(idsOf('pair-391', 'a')).toEqual(['21013-18-1']);
    expect(idsOf('pair-391', 'b')).toEqual(['21013-18-1']);
    // Two Encora openings of one title, each with its own number.
    expect(idsOf('pair-382', 'a')).toEqual(['20788-7-86']);
    expect(idsOf('pair-382', 'b')).toEqual(['20788-7-64']);
  });

  it('a "#" number in brackets needs two or more dash-joined parts, at most five', () => {
    // Made up: no tune posting has these. A plain "(#2)" or "(#1234)" is a count or a list item.
    expect(requisitionIds('Engineer', 'Ranked (#2) and (#1234)')).toEqual([]);
    expect(requisitionIds('Engineer', '(#1-2)')).toEqual(['1-2']);
    expect(requisitionIds('Engineer', '(#1-2-3-4-5)')).toEqual(['1-2-3-4-5']);
    expect(requisitionIds('Engineer', '(#1-2-3-4-5-6)')).toEqual([]);
    expect(requisitionIds('Engineer', '(# 1-2) (#1-2 ) #1-2')).toEqual([]);
    expect(requisitionIds('Engineer', `(#${'1'.repeat(13)}-2)`)).toEqual([]);
  });

  it('reads a bracketed number in a title, though the titles differ (MetroStar "(6842)")', () => {
    expect(posting('pair-239', 'a').title).toBe(
      'Sr. DevOps Engineer III (6842) (Up to $25k Sign-on)',
    );
    expect(idsOf('pair-239', 'a')).toEqual(['6842']);
    expect(idsOf('pair-239', 'b')).toEqual(['6842']);
  });

  it('reads "#3033" in a title (Wade Trim), so two numbered internships keep their own numbers', () => {
    expect(idsOf('pair-187', 'a')).toEqual(['3033']);
    expect(idsOf('pair-187', 'b')).toEqual(['3035']);
  });

  it('a posting that states none has none (Process Street, Kalshi, Toss)', () => {
    expect(idsOf('pair-024', 'a')).toEqual([]);
    expect(idsOf('pair-271', 'a')).toEqual([]);
    expect(idsOf('pair-271', 'b')).toEqual([]);
    expect(idsOf('pair2-033', 'a')).toEqual([]);
  });

  it('hashtags, levels and pay in a title are not requisition numbers', () => {
    // MetroStar's "(Up to $25k Sign-on)", Wyetech's "Software Engineer 2/3", Fantom's "#CJ" and
    // Mozilla's "#LI-REMOTE" (tune pairs pair-239, pair2-112, pair-129, pair-163).
    expect(requisitionIds('Sr. DevOps Engineer (Up to $25k Sign-on)', '')).toEqual([]);
    expect(requisitionIds('Software Engineer 2/3', '')).toEqual([]);
    expect(requisitionIds('Sr. DevOps Engineer (Level 1, 2, 3)', '#CJ #LI-REMOTE')).toEqual([]);
  });

  it('a bracketed year in a title is not a requisition number', () => {
    // No tune posting has one; this title is made up. "(2026)" in two internship titles of one
    // company would otherwise make them one opening.
    expect(requisitionIds('Software Engineer Intern (2026)', '')).toEqual([]);
    expect(requisitionIds('Data Engineer Intern - #2027', '')).toEqual([]);
    expect(requisitionIds('Engineer (1899)', '')).toEqual(['1899']);
    expect(requisitionIds('Engineer (2100)', '')).toEqual(['2100']);
  });

  it('a year after a label in a description is not a requisition number either', () => {
    // Made up: no tune posting has one.
    expect(requisitionIds('Engineer', 'Job ID: 2026. Req ID: 1999')).toEqual([]);
    expect(requisitionIds('Engineer', 'Job ID: 2026-1')).toEqual(['2026-1']);
    expect(requisitionIds('Engineer', 'Job ID: 2100')).toEqual(['2100']);
  });

  it('a number is read only where a requisition label stands before it', () => {
    expect(
      requisitionIds('Engineer', 'We have 4273634028 users. ID: 426224. Required: 5+ years'),
    ).toEqual([]);
    expect(requisitionIds('Engineer', 'Req ID 426224')).toEqual([]);
    expect(requisitionIds('Engineer', 'req id:426224, jr #2026-8145')).toEqual([
      '426224',
      '2026-8145',
    ]);
    expect(requisitionIds('Engineer', 'Requisition ID: 426224')).toEqual(['426224']);
    expect(requisitionIds('Engineer', 'Job ID 426224, job id:426225')).toEqual(['426225']);
    expect(requisitionIds('Engineer', 'Job #: 426224')).toEqual([]);
  });

  it('an id ends where its digits end, and a bare label, a short number or an id glued to words is no id', () => {
    expect(requisitionIds('Engineer', 'Req ID: 4262-')).toEqual(['4262']);
    expect(requisitionIds('Engineer', 'Req ID: R32')).toEqual([]);
    expect(requisitionIds('Engineer', 'Req ID: R328')).toEqual(['r328']);
    expect(requisitionIds('Engineer', 'Req ID: ABCD3288')).toEqual([]);
    expect(requisitionIds('Engineer', 'Req ID: 3288abc')).toEqual([]);
    expect(requisitionIds('Engineer (123)', '')).toEqual([]);
    expect(requisitionIds('Engineer (1234)', '')).toEqual(['1234']);
    expect(requisitionIds('Engineer (1234567890123)', '')).toEqual([]);
    expect(requisitionIds('Engineer #123', '')).toEqual([]);
    expect(requisitionIds('Engineer #1234', '')).toEqual(['1234']);
    expect(requisitionIds('Engineer #1234a', '')).toEqual([]);
  });

  it(`keeps each id once, at most MAX_REQUISITION_IDS (${MAX_REQUISITION_IDS}), title first`, () => {
    expect(requisitionIds('Engineer (6842)', 'Req ID: 6842. JR: 6842')).toEqual(['6842']);
    const many = Array.from({ length: 9 }, (_, i) => `Req ID: 10${i}0`).join(' ');
    expect(requisitionIds('Engineer #9999', many)).toEqual([
      '9999',
      '1000',
      '1010',
      '1020',
      '1030',
    ]);
  });
});
