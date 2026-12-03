import { sql } from 'kysely';
import type { Database } from '../database/database.js';
import { SKILLS, toSkillBits } from '../modules/catalog/domain/skills/index.js';
import { levelOfYears } from '../modules/catalog/domain/tagger/level.js';
import type { Arrangement, Level, Role } from '../modules/catalog/domain/taxonomy.js';

/**
 * A made-up job catalog for measuring the shortlist locally: made-up companies, titles, tags and
 * text, shaped like the real 2026-11-28 fetch of 56,331 developer jobs (docs/data-model.md: size
 * and speed). It exists only to fill a database for speed runs and the end-to-end test; the
 * shortlist's rules are tested on real postings (testing/tune-catalog.ts).
 *
 * Shape, per open job: role by the real mix (software engineer the largest); level not stated on a
 * quarter, years on almost half; arrangement not stated on 30%; 10% with no place and 5% open to
 * anywhere; 0 to 15 skills, common ones far more often; about a quarter listed in the last 30 days,
 * the rest over three years; one posting in ten listed again, and one in twenty with no board date.
 */

export interface SyntheticOptions {
  openJobs: number;
  closedJobs: number;
  /** Same seed, same catalog. */
  seed: number;
  /** "Now" for the dates; the catalog's newest listing is just before it. */
  now: Date;
  /** Characters of description per job (the real median is about 4,000). */
  descriptionChars: number;
  /**
   * Postings that are not developer jobs: small rows with no job (the real fetch kept about 270k
   * beside 56k jobs), so a query that reads postings reads a table of the real size.
   */
  otherPostings: number;
}

/** mulberry32: a small seeded generator, so a seed always makes the same catalog. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Weighted<T> = readonly (readonly [T, number])[];

function pick<T>(rand: () => number, options: Weighted<T>): T {
  const total = options.reduce((sum, [, w]) => sum + w, 0);
  let r = rand() * total;
  for (const [value, w] of options) {
    r -= w;
    if (r < 0) return value;
  }
  return options.at(-1)![0];
}

const ROLE_MIX: Weighted<Role> = [
  ['software_engineer', 30],
  ['backend', 14],
  ['frontend', 7],
  ['full_stack', 8],
  ['mobile', 4],
  ['ai_engineer', 6],
  ['ml_researcher', 3],
  ['data', 9],
  ['devops_platform_sre', 7],
  ['security', 4],
  ['qa_test', 3],
  ['embedded', 3],
  ['solutions_fde', 1.5],
  ['engineering_manager', 1.5],
];

const ROLE_TITLE: Record<Role, readonly string[]> = {
  software_engineer: ['Software Engineer', 'Software Developer', 'Product Engineer'],
  backend: ['Backend Engineer', 'Back End Developer', 'Server Engineer', 'Java Engineer'],
  frontend: ['Frontend Engineer', 'Front-End Developer', 'UI Engineer', 'Web Developer'],
  full_stack: ['Full Stack Engineer', 'Fullstack Developer'],
  mobile: ['iOS Engineer', 'Android Engineer', 'Mobile Developer'],
  ai_engineer: ['AI Engineer', 'Machine Learning Engineer', 'LLM Engineer'],
  ml_researcher: ['Research Scientist', 'ML Researcher', 'Applied Scientist'],
  data: ['Data Engineer', 'Data Scientist', 'Analytics Engineer'],
  devops_platform_sre: ['Site Reliability Engineer', 'Platform Engineer', 'DevOps Engineer'],
  security: ['Security Engineer', 'Application Security Engineer'],
  qa_test: ['QA Engineer', 'Test Automation Engineer', 'Quality Engineer'],
  embedded: ['Embedded Software Engineer', 'Firmware Engineer'],
  solutions_fde: ['Solutions Engineer', 'Forward Deployed Engineer'],
  engineering_manager: ['Engineering Manager', 'Software Engineering Manager'],
};

const LEVEL_MIX: Weighted<Level | null> = [
  [null, 25],
  ['entry', 5],
  ['mid', 20],
  ['senior', 40],
  ['staff_plus', 10],
];
const LEVEL_WORD: Record<Level, readonly string[]> = {
  entry: ['Junior', 'Graduate', 'Associate'],
  mid: ['', 'II'],
  senior: ['Senior', 'Sr.'],
  staff_plus: ['Staff', 'Principal', 'Lead'],
};
const YEARS_OF: Record<Level, readonly number[]> = {
  entry: [0, 1],
  mid: [2, 3, 4],
  senior: [5, 6, 7],
  staff_plus: [8, 10, 12],
};

const ARRANGEMENT_MIX: Weighted<Arrangement | null> = [
  [null, 30],
  ['remote', 25],
  ['hybrid', 25],
  ['onsite', 20],
];

const PLACE_MIX: Weighted<string[]> = [
  [[], 10],
  [['*'], 5],
  [['US'], 45],
  [['GB'], 8],
  [['DE'], 5],
  [['CA'], 4],
  [['IN'], 5],
  [['NL'], 2],
  [['FR'], 2],
  [['ES'], 2],
  [['PL'], 2],
  [['US', 'CA'], 3],
  [['GB', 'DE', 'NL', 'FR', 'ES'], 3],
  [['BR', 'AR', 'MX', 'CO'], 2],
  [['SG', 'AU', 'JP'], 2],
];

const SUFFIXES = [
  '',
  '',
  '',
  ', Payments',
  ', Platform',
  ', Growth',
  ' - Infrastructure',
  ', Core Services',
  ' (Python)',
  ' (Go)',
  ', Developer Tools',
  ', Search',
  ', Data Platform',
  ' - Billing',
];

const SYLLABLES = ['ka', 'lo', 'mi', 'ra', 'zen', 'tor', 'vy', 'quo', 'bel', 'dax', 'nu', 'sol'];
const COMPANY_ENDS = ['Labs', 'Systems', 'AI', 'Health', 'Pay', 'Works', 'Cloud', 'Robotics'];

const WORDS = (
  'we build reliable software for teams around the world you will design ship and run services ' +
  'with a small team our customers depend on the work you do every day and we care about quality ' +
  'testing reviews and clear writing benefits include health cover learning budget and time off'
).split(' ');

/** Active skills, common ones first: the first are drawn far more often (a Zipf-like mix). */
const SKILL_NAMES = SKILLS.filter((s) => !s.retired).map((s) => s.name);

export interface SyntheticJob {
  companyIndex: number;
  title: string;
  role: Role;
  level: Level | null;
  yearsMin: number | null;
  arrangement: Arrangement | null;
  countries: string[];
  skills: string[];
  evidence: Record<string, unknown>;
  description: string;
  /** One date per posting: the board's (or null) and when the catalog first saw it. */
  listings: { postedAt: Date | null; firstSeen: Date }[];
  status: 'open' | 'closed';
}

const DAY = 24 * 60 * 60 * 1000;

export function syntheticCompanies(count: number, seed: number): string[] {
  const rand = random(seed ^ 0x5eed);
  const names = new Set<string>();
  while (names.size < count) {
    const parts = 2 + Math.floor(rand() * 2);
    let name = '';
    for (let i = 0; i < parts; i++) name += SYLLABLES[Math.floor(rand() * SYLLABLES.length)];
    const end = COMPANY_ENDS[Math.floor(rand() * COMPANY_ENDS.length)];
    names.add(`${name[0]!.toUpperCase()}${name.slice(1)} ${end} ${names.size}`);
  }
  return [...names];
}

export function* syntheticJobs(
  options: SyntheticOptions,
  companies: number,
): Generator<SyntheticJob> {
  const rand = random(options.seed);
  const total = options.openJobs + options.closedJobs;
  const between = (a: number, b: number) => a + rand() * (b - a);
  for (let i = 0; i < total; i++) {
    const role = pick(rand, ROLE_MIX);
    const level = pick(rand, LEVEL_MIX);
    const yearsKnown = level === null ? rand() < 0.1 : rand() < 0.6;
    const years =
      level === null
        ? yearsKnown
          ? [0, 2, 3, 5, 7, 10][Math.floor(rand() * 6)]!
          : null
        : yearsKnown
          ? YEARS_OF[level][Math.floor(rand() * YEARS_OF[level].length)]!
          : null;
    const levelWord =
      level === null ? '' : LEVEL_WORD[level][Math.floor(rand() * LEVEL_WORD[level].length)]!;
    const base = ROLE_TITLE[role][Math.floor(rand() * ROLE_TITLE[role].length)]!;
    const suffix = SUFFIXES[Math.floor(rand() * SUFFIXES.length)]!;
    const title = `${levelWord} ${base}${suffix}`.trim();
    const arrangement = pick(rand, ARRANGEMENT_MIX);
    const countries = pick(rand, PLACE_MIX);
    const skillCount = Math.floor(rand() * 16);
    const skills = new Set<string>();
    while (skills.size < skillCount) {
      // Squaring biases toward the start of the list: the common skills.
      skills.add(SKILL_NAMES[Math.floor(rand() ** 2.2 * SKILL_NAMES.length)]!);
    }
    const recent = rand() < 0.26;
    const listedDaysAgo = recent ? between(0, 30) : between(30, 3 * 365);
    const listed = new Date(options.now.getTime() - listedDaysAgo * DAY);
    const undated = rand() < 0.05;
    const listings: SyntheticJob['listings'] = [
      {
        postedAt: undated ? null : listed,
        firstSeen: new Date(listed.getTime() + between(0, DAY)),
      },
    ];
    if (rand() < 0.1) {
      // The same opening listed again later, on the same board.
      const again = new Date(listed.getTime() + between(0, listedDaysAgo) * DAY);
      listings.push({ postedAt: again, firstSeen: new Date(again.getTime() + between(0, DAY)) });
    }
    const words: string[] = [];
    let length = 0;
    while (length < options.descriptionChars) {
      const word = WORDS[Math.floor(rand() * WORDS.length)]!;
      words.push(word);
      length += word.length + 1;
    }
    yield {
      companyIndex: Math.floor(rand() * companies),
      title,
      role,
      level: level === null && years !== null ? levelOfYears(years) : level,
      yearsMin: years,
      arrangement,
      countries,
      skills: [...skills],
      evidence: {
        role: base,
        level: levelWord === '' ? null : levelWord,
        yearsMin: years === null ? null : `${years}+ years of experience`,
        arrangement:
          arrangement === null ? null : arrangement === 'onsite' ? 'on-site' : arrangement,
        countries: countries.length === 0 ? null : countries.join(', '),
        skills: Object.fromEntries([...skills].map((s) => [s, s])),
      },
      description: words.join(' '),
      listings,
      status: i < options.openJobs ? 'open' : 'closed',
    };
  }
}

const BATCH = 500;

/**
 * Writes a synthetic catalog: companies and a board each, then jobs, their postings and posting
 * tags, in batches. The database must be migrated and hold no catalog yet.
 */
export async function seedSyntheticCatalog(
  db: Database,
  options: SyntheticOptions,
  onProgress: (written: number) => void = () => undefined,
): Promise<{ companies: number; jobs: number; postings: number }> {
  const companyCount = Math.max(1, Math.round((options.openJobs + options.closedJobs) / 20));
  const names = syntheticCompanies(companyCount, options.seed);
  const companyIds: string[] = [];
  const boardIds: string[] = [];
  for (let i = 0; i < names.length; i += BATCH) {
    const chunk = names.slice(i, i + BATCH);
    const companies = await db
      .insertInto('companies')
      .values(chunk.map((name) => ({ name })))
      .returning('id')
      .execute();
    const boards = await db
      .insertInto('boards')
      .values(
        companies.map((c, j) => ({
          company_id: c.id,
          ats: 'greenhouse' as const,
          slug: `synthetic-${i + j}`,
          state: 'active' as const,
        })),
      )
      .returning('id')
      .execute();
    companyIds.push(...companies.map((c) => c.id));
    boardIds.push(...boards.map((b) => b.id));
  }

  let jobs = 0;
  let postings = 0;
  let batch: SyntheticJob[] = [];
  const flush = async () => {
    if (batch.length === 0) return;
    const rows = await db
      .insertInto('jobs')
      .values(
        batch.map((job, j) => {
          const posted = job.listings.map((l) => l.postedAt).filter((d) => d !== null);
          return {
            company_id: companyIds[job.companyIndex]!,
            title: job.title,
            role: job.role,
            level: job.level,
            years_min: job.yearsMin,
            arrangement: job.arrangement,
            countries: job.countries,
            skill_bits: toSkillBits(job.skills),
            skills: job.skills,
            excerpt: job.status === 'open' ? job.description.slice(0, 279) : null,
            description: job.status === 'open' ? job.description : null,
            posted_at:
              posted.length === 0 ? null : new Date(Math.min(...posted.map((d) => d.getTime()))),
            status: job.status,
            evidence: JSON.stringify(job.evidence),
            tagger_version: 'synthetic',
            dedup_key: `synthetic|${jobs + j}`,
            created_at: job.listings[0]!.firstSeen,
            updated_at: job.listings[0]!.firstSeen,
          };
        }),
      )
      .returning('id')
      .execute();
    const postingRows = batch.flatMap((job, j) =>
      job.listings.map((l, k) => ({
        board_id: boardIds[job.companyIndex]!,
        external_id: `${jobs + j}-${k}`,
        url: `https://example.com/jobs/${jobs + j}-${k}`,
        content_hash: `synthetic:${jobs + j}-${k}`,
        verdict: 'developer' as const,
        verdict_reason: `${job.role}: synthetic`,
        job_id: rows[j]!.id,
        role: job.role,
        first_seen: l.firstSeen,
        posted_at: l.postedAt,
        closed_at: job.status === 'closed' ? l.firstSeen : null,
      })),
    );
    const saved = await db
      .insertInto('postings')
      .values(postingRows.map(({ role: _role, ...row }) => row))
      .returning('id')
      .execute();
    await db
      .insertInto('posting_tags')
      .values(
        saved.map((p, k) => ({
          posting_id: p.id,
          content_hash: postingRows[k]!.content_hash,
          role: postingRows[k]!.role,
          tagger_version: 'synthetic',
          tagged_at: postingRows[k]!.first_seen,
        })),
      )
      .execute();
    jobs += batch.length;
    postings += saved.length;
    batch = [];
    onProgress(jobs);
  };
  for (const job of syntheticJobs(options, companyIds.length)) {
    batch.push(job);
    if (batch.length === BATCH) await flush();
  }
  await flush();
  const rand = random(options.seed ^ 0x07e4);
  for (let i = 0; i < options.otherPostings; i += BATCH * 4) {
    const rows = [];
    for (let k = i; k < Math.min(options.otherPostings, i + BATCH * 4); k++) {
      const seen = new Date(options.now.getTime() - rand() * 3 * 365 * DAY);
      const board = boardIds[Math.floor(rand() * boardIds.length)]!;
      rows.push({
        board_id: board,
        external_id: `other-${k}`,
        url: `https://example.com/jobs/other-${k}`,
        content_hash: `synthetic:other-${k}`,
        verdict: 'not_developer' as const,
        verdict_reason: 'not a developer role: synthetic',
        first_seen: seen,
        posted_at: rand() < 0.95 ? seen : null,
        closed_at: rand() < 0.3 ? seen : null,
      });
    }
    await db.insertInto('postings').values(rows).execute();
    postings += rows.length;
  }
  await sql`analyze`.execute(db);
  return { companies: companyIds.length, jobs, postings };
}
