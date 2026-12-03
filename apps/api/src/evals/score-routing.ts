import type { ModelUsage } from '../modules/catalog/application/ports/tag-model.js';
import {
  checkSkill,
  checkTag,
  type TagField,
} from '../modules/catalog/domain/tagger/quote-check.js';
import { NOT_DEVELOPER, ROLES } from '../modules/catalog/domain/taxonomy.js';
import { atMost, judge, reported, type Metric } from './score-metric.js';
import type { TaggerCase } from './score-tagger.js';

/**
 * Numbers for the AI tagger beyond evals 1-3: developer jobs it drops, how postings were routed
 * (ADR 012), eval 12 (every stored tag quotes the posting) and tokens and cost per path. The answer is untrusted, as in
 * score-tagger.ts: route information that is missing or malformed is simply not counted.
 */
const PATHS = ['full_read', 'title_check_then_full_read', 'title_check_only'] as const;
type Path = (typeof PATHS)[number];

interface Route {
  path: Path;
  fallback: unknown;
  /** The title check run on its own on every posting, when the eval asked for it. */
  auditTitle: unknown;
  calls: ModelUsage[];
  auditUsage: ModelUsage[];
}

function isUsage(value: unknown): value is ModelUsage {
  if (typeof value !== 'object' || value === null) return false;
  const u = value as Record<string, unknown>;
  const finite = (key: string) => typeof u[key] === 'number' && Number.isFinite(u[key]);
  return (
    ['inputTokens', 'cachedInputTokens', 'outputTokens'].every(finite) &&
    (u.costUsd === undefined || finite('costUsd'))
  );
}

function route(answer: unknown): Route | null {
  if (typeof answer !== 'object' || answer === null) return null;
  const a = answer as Record<string, unknown>;
  if (!(PATHS as readonly unknown[]).includes(a.path)) return null;
  const calls = Array.isArray(a.calls)
    ? a.calls.map((c: unknown) => (c as { usage?: unknown } | null)?.usage).filter(isUsage)
    : [];
  const auditUsage = Array.isArray(a.auditUsage) ? a.auditUsage.filter(isUsage) : [];
  return {
    path: a.path as Path,
    fallback: a.fallback ?? null,
    auditTitle: a.auditTitle,
    calls,
    auditUsage,
  };
}

const isDeveloper = (c: TaggerCase) => c.label.role.value !== NOT_DEVELOPER;
const count = <T>(items: T[], test: (item: T) => boolean) => items.filter(test).length;
const routed = (cases: TaggerCase[]) =>
  cases.flatMap((c) => {
    const r = route(c.answer);
    return r === null ? [] : [{ c, r }];
  });

/** Ids of developer postings that never got a full read: invisible later, so listed by name. */
export function keptOut(cases: TaggerCase[]): string[] {
  return routed(cases)
    .filter(({ c, r }) => isDeveloper(c) && r.path === 'title_check_only')
    .map(({ c }) => c.label.id);
}

/** The final role, when the answer has one that is a developer role. */
function developerRole(answer: unknown): boolean {
  if (typeof answer !== 'object' || answer === null) return false;
  const role = (answer as { role?: { value?: unknown } | null }).role;
  return (ROLES as readonly unknown[]).includes(role?.value);
}

/**
 * Ids of developer postings whose final role is not a developer role, on any path (a full read
 * that said not_developer, a title check that kept the job out, a code tag kept as fallback), or
 * with no role or no answer at all. No role-based shortlist would ever show them.
 */
export function droppedDevelopers(cases: TaggerCase[]): string[] {
  return cases.filter((c) => isDeveloper(c) && !developerRole(c.answer)).map((c) => c.label.id);
}

const FIELDS: TagField[] = ['role', 'level', 'yearsMin', 'arrangement', 'countries'];

/** Stored tags (five fields and each skill) and how many fail the production quote check. */
function quoteChecks(cases: TaggerCase[]): { failing: number; total: number } {
  let failing = 0;
  let total = 0;
  for (const c of cases) {
    const a = (typeof c.answer === 'object' && c.answer !== null ? c.answer : {}) as Record<
      string,
      unknown
    >;
    for (const field of FIELDS) {
      total += 1;
      if (!checkTag(field, a[field], c.label.input)) failing += 1;
    }
    for (const skill of Array.isArray(a.skills) ? (a.skills as unknown[]) : []) {
      total += 1;
      const { name, evidence } = (skill ?? {}) as { name?: unknown; evidence?: unknown };
      if (typeof name !== 'string' || !checkSkill(name, evidence, c.label.input)) failing += 1;
    }
  }
  return { failing, total };
}

/**
 * A title check keeps a job out of the full read on "not developer", and on no valid answer at all
 * (null), since production then keeps the code tags.
 */
const keepsOut = (verdict: unknown) => verdict === 'not_developer' || verdict === null;

export function scoreRouting(cases: TaggerCase[]): Metric[] {
  const all = routed(cases);
  const developers = all.filter(({ c }) => isDeveloper(c));
  const others = all.filter(({ c }) => !isDeveloper(c));
  const audited = (items: typeof all) => items.filter(({ r }) => r.auditTitle !== undefined);
  const { failing, total } = quoteChecks(cases);
  return [
    judge(
      'developer jobs the model drops (final role not a developer role)',
      droppedDevelopers(cases).length,
      count(cases, isDeveloper),
      atMost(0),
    ),
    reported(
      'routing: developer jobs kept out of the full read',
      count(developers, ({ r }) => r.path === 'title_check_only'),
      developers.length,
    ),
    reported(
      'routing: non-developer jobs given a full read',
      count(others, ({ r }) => r.path !== 'title_check_only'),
      others.length,
    ),
    reported(
      'title check alone: developer jobs called not developer',
      count(audited(developers), ({ r }) => keepsOut(r.auditTitle)),
      audited(developers).length,
    ),
    reported(
      'title check alone: non-developer jobs sent on to a full read',
      count(audited(others), ({ r }) => !keepsOut(r.auditTitle)),
      audited(others).length,
    ),
    reported(
      'fallbacks to code tags',
      count(all, ({ r }) => r.fallback !== null),
      all.length,
    ),
    judge('eval 12: stored tags failing the quote check', failing, total, atMost(0)),
  ];
}

const sum = (usages: ModelUsage[]): ModelUsage =>
  usages.reduce(
    (t, u) => ({
      inputTokens: t.inputTokens + u.inputTokens,
      cachedInputTokens: t.cachedInputTokens + u.cachedInputTokens,
      outputTokens: t.outputTokens + u.outputTokens,
      costUsd: (t.costUsd ?? 0) + (u.costUsd ?? 0),
    }),
    { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, costUsd: 0 },
  );

/**
 * One line: postings, mean tokens per posting, and the cost of 1,000 such postings from the cost each
 * call reported. Calls with no cost figure are counted and named, so the cost is never quietly low.
 */
function line(name: string, postings: number, usages: ModelUsage[]): string {
  const plural = postings === 1 ? 'posting' : 'postings';
  if (postings === 0) return `  ${name.padEnd(28)}  0 postings`;
  const total = sum(usages);
  const mean = (n: number) => Math.round(n / postings);
  const per1000 = ((total.costUsd ?? 0) / postings) * 1000;
  const uncosted = usages.filter((u) => u.costUsd === undefined).length;
  const note =
    uncosted === 0 ? '' : ` (${uncosted} ${uncosted === 1 ? 'call' : 'calls'} reported no cost)`;
  return [
    `  ${name.padEnd(28)}`,
    `${postings} ${plural}`.padEnd(13),
    `${mean(total.inputTokens)} in (${mean(total.cachedInputTokens)} cached)`.padEnd(24),
    `${mean(total.outputTokens)} out`.padEnd(9),
    `$${per1000.toFixed(3)} per 1,000${note}`,
  ].join('  ');
}

/**
 * Tokens and cost per routing path, for the whole set, and for the title check run alone. `source`
 * says what the cost figures are (for the CLI: the API list-price equivalent it reports).
 */
export function costLines(cases: TaggerCase[], source: string): string[] {
  const all = routed(cases).map(({ r }) => r);
  const lines = [`tokens per posting and cost per 1,000 postings (${source}):`];
  for (const path of PATHS) {
    const on = all.filter((r) => r.path === path);
    lines.push(
      line(
        path,
        on.length,
        on.flatMap((r) => r.calls),
      ),
    );
  }
  lines.push(
    line(
      'all paths',
      all.length,
      all.flatMap((r) => r.calls),
    ),
  );
  const audited = all.filter((r) => r.auditUsage.length > 0);
  if (audited.length > 0) {
    lines.push(
      line(
        'title check alone',
        audited.length,
        audited.flatMap((r) => r.auditUsage),
      ),
    );
  }
  return lines;
}
