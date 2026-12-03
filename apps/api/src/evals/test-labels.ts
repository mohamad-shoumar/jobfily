import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TaggerAnswer } from './contracts.js';
import type { DedupPairLabel, TaggerLabel } from './labels.js';

/**
 * Hand-built labels for the scorer and runner tests. The scorers are what is under test here, so the
 * postings only need to hold the quoted words; real postings are used by the tagger's own tests.
 */
export const DESCRIPTION =
  'You have 5+ years of experience with Go and PostgreSQL. We also use Kafka. Hybrid: 3 days a week in our London office.';

export function posting(externalId: string, title = 'Senior Backend Engineer') {
  return {
    ats: 'greenhouse' as const,
    board: 'acme',
    externalId,
    url: `https://boards.greenhouse.io/acme/jobs/${externalId}`,
    title,
    locationText: 'London, UK',
    descriptionText: DESCRIPTION,
  };
}

let next = 0;

/** A senior backend job in London with every tag stated; override what a test needs. */
export function label(overrides: Partial<TaggerLabel> = {}): TaggerLabel {
  next += 1;
  const input = overrides.input ?? posting(String(next));
  return {
    id: `greenhouse:acme:${input.externalId}`,
    input,
    role: { value: 'backend', evidence: 'Backend Engineer' },
    level: { value: 'senior', evidence: 'Senior' },
    yearsMin: { value: 5, evidence: '5+ years' },
    arrangement: { value: 'hybrid', evidence: 'Hybrid' },
    countries: { value: ['GB'], evidence: 'London, UK' },
    skills: [
      { name: 'go', evidence: 'Go' },
      { name: 'postgresql', evidence: 'PostgreSQL' },
    ],
    ...overrides,
  };
}

/** The answer a perfect tagger gives: the label's own tags. */
export function rightAnswer(l: TaggerLabel): TaggerAnswer {
  return {
    role: l.role,
    level: l.level,
    yearsMin: l.yearsMin,
    arrangement: l.arrangement,
    countries: l.countries,
    skills: l.skills,
  };
}

export const NOT_STATED_TAG = { value: 'not_stated' as const, evidence: null };

export function pair(sameOpening: boolean, id = String((next += 1))): DedupPairLabel {
  return {
    id: `pair-${id}`,
    a: posting(`${id}a`),
    b: { ...posting(`${id}b`), ats: 'lever' },
    sameOpening,
    why: sameOpening ? 'same title and office on two boards' : 'different team',
  };
}

/**
 * Reads a file by its path from the repo root. The root is found by walking up to pnpm-workspace.yaml,
 * so the same test works in the repo and in the copy of the package that mutation testing runs in.
 */
export function readRepoFile(path: string): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(dir, 'pnpm-workspace.yaml'))) {
    const up = dirname(dir);
    if (up === dir)
      throw new Error(`no pnpm-workspace.yaml above ${fileURLToPath(import.meta.url)}`);
    dir = up;
  }
  return readFileSync(join(dir, path), 'utf8');
}
