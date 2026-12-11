import { describe, expect, it } from 'vitest';
import { placeOf } from './place';
import { newRun, NO_NOTE } from './run';
import type { Run } from './stored';

const NOW = Date.parse('2026-12-11T09:00:00Z');
const FORM = 'https://careers.example.com/jobs/1/apply';

type Ats = NonNullable<Run['posting']>['ats'];
const runOn = (ats: Ats, externalId: string, over: Partial<Run> = {}): Run => ({
  ...newRun('r1', '1', NOW),
  posting: { ats, externalId },
  ...over,
});
/** A run whose form, on the company's own site, was filled. */
const filled = (over: Partial<Run> = {}) =>
  runOn('greenhouse', '4001', { state: 'filled', begun: true, form: FORM, ...over });
const place = (run: Run, url: string, { from = '', wentAt = null as number | null } = {}) =>
  placeOf(run, { ...NO_NOTE, wentAt }, { url, from, now: NOW });

describe('on the four job sites, the run’s page is the one of its posting', () => {
  // The shapes of the sites' real addresses, with made-up ids.
  it.each([
    ['greenhouse', '4001', 'https://job-boards.greenhouse.io/embed/job_app?for=acme&token=4001'],
    ['greenhouse', '4001', 'https://boards.greenhouse.io/acme/jobs/4001?gh_src=x'],
    ['greenhouse', '4001', 'https://job-boards.eu.greenhouse.io/acme/jobs/4001/confirmation'],
    ['lever', 'ab-1', 'https://jobs.eu.lever.co/acme/ab-1/apply'],
    ['lever', 'ab-1', 'https://jobs.lever.co/acme/ab-1/thanks'],
    ['ashby', 'ab-1', 'https://jobs.ashbyhq.com/Acme%20Labs/ab-1/application'],
    ['workable', 'AB12', 'https://apply.workable.com/acme/j/AB12/apply/'],
    ['workable', 'AB12', 'https://apply.workable.com/j/AB12'],
  ] as const)('%s: %s', (ats, id, url) => {
    expect(place(runOn(ats, id, { begun: true, state: 'filled' }), url)).toBe('own');
    // Whatever the run waits for and whatever was clicked, another posting is not it.
    const other = runOn(ats, '9', { state: 'needs_check', form: url });
    expect(place(other, url, { from: url, wentAt: NOW })).toBeNull();
  });

  it('an id of the same letters on another site, or as a word in the address, is not it', () => {
    const run = runOn('lever', 'ab-1');
    expect(place(run, 'https://jobs.ashbyhq.com/acme/ab-1/application')).toBeNull();
    expect(place(run, 'https://jobs.lever.co/acme/other?from=ab-1')).toBeNull();
  });

  it('the list of jobs a closed one leads to may say so, and gets nothing', () => {
    const list = 'https://job-boards.greenhouse.io/acme?error=true';
    expect(place(runOn('greenhouse', '4001'), list)).toBe('notice');
    expect(place(runOn('greenhouse', '4001', { begun: true }), list)).toBeNull();
  });
});

describe('on any other site', () => {
  it('the first page the tab opened is the form, also when the job site led on to it', () => {
    const opened = 'https://job-boards.greenhouse.io/embed/job_app?for=acme&token=4001';
    expect(place(runOn('greenhouse', '4001'), FORM)).toBe('own');
    expect(place(runOn('greenhouse', '4001', { form: opened }), FORM, { from: opened })).toBe(
      'own',
    );
    // The user typed another address.
    expect(place(runOn('greenhouse', '4001', { form: opened }), FORM)).toBeNull();
    expect(
      place(runOn('greenhouse', '4001', { form: opened, begun: true }), FORM, { from: opened }),
    ).toBeNull();
  });

  it('its next page is the one a click in the form led to, on the same site and soon', () => {
    const next = 'https://careers.example.com/jobs/1/step-2';
    expect(place(filled(), next, { wentAt: NOW - 5_000 })).toBe('own');
    expect(place(filled(), next)).toBeNull();
    expect(place(filled(), next, { wentAt: NOW - 10 * 60_000 })).toBeNull();
    expect(place(filled(), 'https://elsewhere.example/apply', { wentAt: NOW })).toBeNull();
  });

  it('the same address again is still the form; another job there is not', () => {
    expect(place(filled(), `${FORM}#form`)).toBe('own');
    expect(place(filled(), 'https://careers.example.com/jobs/2/apply')).toBeNull();
    expect(place(filled(), `${FORM}?job=2`)).toBeNull();
  });

  it('while the run waits for the user, another page is the form only when they say so', () => {
    const behind = 'https://forms.example/apply';
    expect(place(filled({ state: 'needs_check' }), behind)).toBe('ask');
    expect(place(filled({ state: 'failed', failure: 'sign_in_needed' }), behind)).toBe('ask');
    expect(place(filled({ state: 'failed', failure: 'tab_closed' }), behind)).toBeNull();
    expect(place(filled({ state: 'needs_check', applied: true }), behind)).toBeNull();
  });
});

it('an address the extension may not see is nobody’s', () => {
  expect(place(filled({ state: 'needs_check' }), '')).toBeNull();
});
