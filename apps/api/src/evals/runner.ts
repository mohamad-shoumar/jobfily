import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import type { Clock } from '../shared/clock.js';
import { EvalSetupError, type AiTargetOptions } from './contracts.js';
import { CategoryLabelFile, DedupLabelFile, TaggerLabelFile, type TaggerLabel } from './labels.js';
import type { EvalRegistry } from './registry.js';
import { renderTable } from './report.js';
import { rightCategory, scoreCategories } from './score-categories.js';
import { scoreDedup, type DedupCase } from './score-dedup.js';
import { failed, type Metric } from './score-metric.js';
import { costLines, droppedDevelopers, keptOut, scoreRouting } from './score-routing.js';
import { missingSkills, scoreTagger, type TaggerCase } from './score-tagger.js';

/**
 * `pnpm eval tagger|dedup [--hidden|--check] [--json <file>]`. Reads the labels, runs the registered code on
 * every item, prints a table of numbers against their targets. Exit 0 = every judged target met,
 * 1 = a target failed, 2 = it could not run (bad arguments, no labels, nothing registered, recorded
 * model replies missing).
 *
 * The tagger eval scores the code tagger and, when one is registered, the AI tagger (its options:
 * --tagger code|ai|ai-only to score one, --record to call the model for missing replies, --max-usd
 * to cap that spend, --sample N to score N items spread over the set). See evals/tagger/README.md.
 *
 * --hidden reads $JOBFILY_HIDDEN_EVALS_DIR/<name>/hidden.json (outside the repo), prints totals only,
 * and appends one line to evals/hidden-runs.log, so every look at the hidden split is on record.
 * --check does the same with check.json in that folder: a second outside set, used to measure
 * changes between hidden runs. A tune run also prints notes drawn from the labels themselves (ids,
 * skill names); a check or hidden run never does.
 */
export interface RunDeps {
  registry: EvalRegistry;
  /** The repo root, holding evals/. */
  root: string;
  /** Where a relative --json path is resolved: the folder pnpm was run from. */
  cwd: string;
  env: Record<string, string | undefined>;
  clock: Clock;
  gitCommit: () => string;
  write: (text: string) => void;
}

const EVALS = ['tagger', 'dedup', 'categories'] as const;
type EvalName = (typeof EVALS)[number];

export const USAGE =
  'usage: pnpm eval tagger|dedup|categories [--hidden|--check] [--json <file>] [--tagger code|ai|ai-only] [--record] [--max-usd <n>] [--sample <n>]';
const HIDDEN_ENV = 'JOBFILY_HIDDEN_EVALS_DIR';

/** tune is in the repo; check and hidden are read from $JOBFILY_HIDDEN_EVALS_DIR and logged. */
type Split = 'tune' | 'check' | 'hidden';

const TAGGERS = ['code', 'ai', 'ai-only'] as const;
type TaggerName = (typeof TAGGERS)[number];

/** The spend cap of a --record run when none is given, in US dollars. */
export const DEFAULT_MAX_USD = 1;
/** Postings tagged at once by an async tagger (replay is instant; a --record run waits on the model). */
export const CONCURRENCY = 8;

interface Args {
  name: EvalName;
  split: Split;
  json: string | null;
  tagger: TaggerName | null;
  record: boolean;
  maxUsd: number;
  sample: number | null;
}

/** Thrown for anything that stops the eval before it scores: exit 2 with this message. */
class CannotRun extends Error {}

function positive(text: string | undefined): number | null {
  if (text === undefined || !/^\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return n > 0 ? n : null;
}

function parseArgs(argv: string[]): Args | null {
  const args: Omit<Args, 'name'> = {
    split: 'tune',
    json: null,
    tagger: null,
    record: false,
    maxUsd: DEFAULT_MAX_USD,
    sample: null,
  };
  let name: EvalName | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    const value = () => argv[(i += 1)];
    if (arg === '--hidden' || arg === '--check') {
      const split = arg === '--hidden' ? 'hidden' : 'check';
      // One outside split per run: --hidden and --check together is a usage error.
      if (args.split !== 'tune' && args.split !== split) return null;
      args.split = split;
    } else if (arg === '--record') args.record = true;
    else if (arg === '--json') {
      const path = value();
      if (path === undefined || path.startsWith('--')) return null;
      args.json = path;
    } else if (arg === '--tagger') {
      const tagger = value();
      if (!(TAGGERS as readonly (string | undefined)[]).includes(tagger)) return null;
      args.tagger = tagger as TaggerName;
    } else if (arg === '--max-usd') {
      const max = positive(value());
      if (max === null) return null;
      args.maxUsd = max;
    } else if (arg === '--sample') {
      const sample = positive(value());
      if (sample === null || !Number.isInteger(sample)) return null;
      args.sample = sample;
    } else if (name === null && (EVALS as readonly string[]).includes(arg)) name = arg as EvalName;
    else return null;
  }
  return name === null ? null : { ...args, name };
}

function loadLabels<T>(file: string, schema: z.ZodType<T>): T {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
    throw new CannotRun(missing ? `no label file at ${file}` : `cannot read ${file}`);
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new CannotRun(`${file} is not valid JSON`);
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new CannotRun(
      `${file} does not match the label format:\n${z.prettifyError(parsed.error)}`,
    );
  }
  return parsed.data;
}

/** Runs the code on one input; a throw is recorded as no answer (undefined), never as a crash. */
function attempt<T>(run: () => T, onThrow: () => void): T | undefined {
  try {
    return run();
  } catch {
    onThrow();
    return undefined;
  }
}

/** The async form: a rejected promise is no answer too. */
async function attemptAsync(run: () => unknown, onThrow: () => void): Promise<unknown> {
  try {
    return await run();
  } catch {
    onThrow();
    return undefined;
  }
}

/** `work` on every item, at most `limit` at a time, results in item order. */
async function pool<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await work(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** n items spread evenly over the list (the first, then every k-th), so a sample covers every board. */
export function spread<T>(items: T[], n: number | null): T[] {
  if (n === null || n >= items.length) return items;
  return Array.from({ length: n }, (_, i) => items[Math.floor((i * items.length) / n)]!);
}

interface Scored {
  /** The tagger scored ("code", "ai", "ai-only"); null for dedup. */
  tagger: TaggerName | null;
  /** A line naming what is scored, printed above the table when more than one tagger runs. */
  title: string | null;
  items: number;
  noun: string;
  threw: number;
  metrics: Metric[];
  /** Lines quoting the labels (skill names, say): printed on the tune split only. */
  labelNotes: string[];
  /** Totals printed after the table on every split (routing cost, replies recorded). */
  notes: string[];
}

/** How many of the most frequent missing skill names a tune run lists. */
export const MISSING_SKILLS_SHOWN = 20;

/** The labelled skills the registry lacks: how many, and the most frequent names to add next. */
function missingSkillNotes(labels: TaggerLabel[]): string[] {
  const missing = missingSkills(labels);
  if (missing.length === 0) return [];
  const total = missing.reduce((sum, m) => sum + m.count, 0);
  const shown = missing.slice(0, MISSING_SKILLS_SHOWN);
  const width = Math.max(...shown.map((m) => m.name.length));
  return [
    `labelled skills the registry does not know: ${total} (${missing.length} names); most frequent:`,
    ...shown.map((m) => `  ${m.name.padEnd(width)}  ${m.count}`),
  ];
}

async function scoreCode(labels: TaggerLabel[], deps: RunDeps): Promise<Scored> {
  const tagger = deps.registry.tagger;
  if (!tagger)
    throw new CannotRun('no tagger registered yet: add it to apps/api/src/evals/registry.ts');
  let threw = 0;
  const answers = await pool(labels, CONCURRENCY, (label) =>
    attemptAsync(
      () => tagger(structuredClone(label.input)),
      () => (threw += 1),
    ),
  );
  const cases = labels.map((label, i): TaggerCase => ({ label, answer: answers[i] }));
  return {
    tagger: 'code',
    title: 'code tagger',
    items: labels.length,
    noun: 'items',
    threw,
    metrics: scoreTagger(cases),
    labelNotes: missingSkillNotes(labels),
    notes: [],
  };
}

async function scoreAi(
  name: 'ai' | 'ai-only',
  labels: TaggerLabel[],
  args: Args,
  deps: RunDeps,
): Promise<Scored> {
  const factory = deps.registry.aiTagger;
  if (!factory)
    throw new CannotRun('no AI tagger registered yet: add it to apps/api/src/evals/registry.ts');
  const options: AiTargetOptions = {
    mode: name,
    repliesDir: join(evalDir(args, deps), 'replies'),
    record: args.record,
    maxUsd: args.maxUsd,
    env: deps.env,
  };
  let target;
  try {
    target = factory(options);
  } catch (error) {
    if (error instanceof EvalSetupError) throw new CannotRun(error.message);
    throw error;
  }
  let threw = 0;
  const answers = await pool(labels, CONCURRENCY, (label) =>
    attemptAsync(
      () => target.tag(structuredClone(label.input)),
      () => (threw += 1),
    ),
  );
  const finish = target.finish();
  for (const note of finish.notes ?? []) deps.write(`${note}\n`);
  if (finish.cannotRun !== null) throw new CannotRun(finish.cannotRun);
  const cases = labels.map((label, i): TaggerCase => ({ label, answer: answers[i] }));
  const ids = keptOut(cases);
  const dropped = droppedDevelopers(cases);
  const labelNotes = [
    ...(ids.length === 0
      ? []
      : [`developer postings kept out of the full read: ${ids.join(', ')}`]),
    ...(dropped.length === 0 ? [] : [`developer postings the model drops: ${dropped.join(', ')}`]),
  ];
  return {
    tagger: name,
    title: target.title,
    items: labels.length,
    noun: 'items',
    threw,
    metrics: [...scoreTagger(cases), ...scoreRouting(cases)],
    labelNotes,
    notes: costLines(cases, target.costSource),
  };
}

/** One run per tagger, scored and printed in turn, so a later one that can't run keeps the earlier tables. */
function taggerRuns(file: string, args: Args, deps: RunDeps): (() => Promise<Scored>)[] {
  const labels = spread(loadLabels(file, TaggerLabelFile), args.sample);
  const names: TaggerName[] =
    args.tagger !== null ? [args.tagger] : deps.registry.aiTagger ? ['code', 'ai'] : ['code'];
  return names.map((name) =>
    name === 'code' ? () => scoreCode(labels, deps) : () => scoreAi(name, labels, args, deps),
  );
}

function scoreDedupFile(file: string, args: Args, deps: RunDeps): Scored {
  const sameOpening = deps.registry.sameOpening;
  if (!sameOpening)
    throw new CannotRun(
      'no dedup pair function registered yet: add it to apps/api/src/evals/registry.ts',
    );
  const labels = spread(loadLabels(file, DedupLabelFile), args.sample);
  let threw = 0;
  const cases = labels.map((label): DedupCase => ({
    label,
    answer: attempt(
      () => sameOpening(structuredClone(label.a), structuredClone(label.b)),
      () => (threw += 1),
    ),
  }));
  return {
    tagger: null,
    title: null,
    items: labels.length,
    noun: 'pairs',
    threw,
    metrics: scoreDedup(cases),
    labelNotes: [],
    notes: [],
  };
}

/** Eval 8: every labelled question through the registered categorizer (recorded replies). */
async function scoreCategoryFile(file: string, args: Args, deps: RunDeps): Promise<Scored> {
  const factory = deps.registry.categorizer;
  if (!factory)
    throw new CannotRun('no categorizer registered yet: add it to apps/api/src/evals/registry.ts');
  const labels = spread(loadLabels(file, CategoryLabelFile), args.sample);
  const target = factory({
    repliesDir: join(evalDir(args, deps), 'replies'),
    record: args.record,
    maxUsd: args.maxUsd,
  });
  let threw = 0;
  const answers = await target
    .categorize(labels.map(({ question, kind, options }) => ({ question, kind, options })))
    .catch(() => {
      threw = labels.length;
      return [];
    });
  const finish = target.finish();
  for (const note of finish.notes ?? []) deps.write(`${note}\n`);
  if (finish.cannotRun !== null) throw new CannotRun(finish.cannotRun);
  const cases = labels.map((label, i) => ({ label, answer: answers[i] }));
  const wrong = cases.filter(
    (c) => !c.label.unsure && c.answer?.confident && !rightCategory(c.label, c.answer),
  );
  return {
    tagger: null,
    title: target.title,
    items: labels.length,
    noun: 'questions',
    threw,
    metrics: scoreCategories(cases),
    labelNotes: wrong.map(
      (c) =>
        `wrong and confident: ${c.label.id} labelled ${c.label.category}, said ${c.answer!.category}`,
    ),
    notes: [],
  };
}

/**
 * The folder of this eval's files: evals/<name> in the repo for tune, $JOBFILY_HIDDEN_EVALS_DIR/<name>
 * for check and hidden (their recorded replies too).
 */
function evalDir(args: Args, deps: RunDeps): string {
  if (args.split === 'tune') return join(deps.root, 'evals', args.name);
  const dir = deps.env[HIDDEN_ENV];
  if (!dir) {
    throw new CannotRun(
      `${HIDDEN_ENV} is not set: --${args.split} reads $${HIDDEN_ENV}/${args.name}/${args.split}.json, kept outside the repo`,
    );
  }
  return join(dir, args.name);
}

function labelFile(args: Args, deps: RunDeps): string {
  return join(evalDir(args, deps), `${args.split}.json`);
}

/** "tagger" for the code tagger (as before the AI tagger), "tagger ai" for the others. */
function runName(args: Args, scored: Scored): string {
  return scored.tagger === null || scored.tagger === 'code'
    ? args.name
    : `${args.name} ${scored.tagger}`;
}

export async function runEval(argv: string[], deps: RunDeps): Promise<number> {
  const say = (text: string) => deps.write(`${text}\n`);
  const args = parseArgs(argv);
  if (!args) {
    say(USAGE);
    return 2;
  }
  const split = args.split;
  let runs: (() => Promise<Scored>)[];
  try {
    const file = labelFile(args, deps);
    runs =
      args.name === 'tagger'
        ? taggerRuns(file, args, deps)
        : args.name === 'categories'
          ? [() => scoreCategoryFile(file, args, deps)]
          : [() => Promise.resolve(scoreDedupFile(file, args, deps))];
  } catch (error) {
    if (!(error instanceof CannotRun)) throw error;
    say(error.message);
    return 2;
  }

  const several = runs.length > 1;
  const summaries: { scored: Scored; passed: boolean }[] = [];
  let stopped = false;
  for (const run of runs) {
    let scored: Scored;
    try {
      scored = await run();
    } catch (error) {
      if (!(error instanceof CannotRun)) throw error;
      say(error.message);
      stopped = true;
      break;
    }
    const ok = !failed(scored.metrics);
    if (several && scored.title !== null) say(`== ${scored.title}`);
    say(renderTable(scored.metrics));
    say('');
    if (split === 'tune' && scored.labelNotes.length > 0) {
      for (const line of scored.labelNotes) say(line);
      say('');
    }
    if (scored.notes.length > 0) {
      for (const line of scored.notes) say(line);
      say('');
    }
    if (scored.threw > 0)
      say(`${scored.threw} ${scored.threw === 1 ? 'item' : 'items'} threw; scored as no answer`);
    say(
      `${runName(args, scored)} (${split}, ${scored.items} ${scored.noun}): ${ok ? 'PASS' : 'FAIL'}`,
    );
    if (several) say('');
    summaries.push({ scored, passed: ok });
  }
  if (summaries.length === 0) return 2;
  const passed = summaries.every((s) => s.passed);

  // Every look at an outside split is on record, one line per tagger.
  if (split !== 'tune') {
    const log = join(deps.root, 'evals', 'hidden-runs.log');
    mkdirSync(dirname(log), { recursive: true });
    for (const { scored, passed: ok } of summaries) {
      const scores = Object.fromEntries(
        scored.metrics.map((m) => [m.name, { hits: m.hits, total: m.total, status: m.status }]),
      );
      const line = {
        at: deps.clock.now().toISOString(),
        commit: deps.gitCommit(),
        eval: args.name,
        ...(scored.tagger === null ? {} : { tagger: scored.tagger }),
        split,
        items: scored.items,
        threw: scored.threw,
        passed: ok,
        scores,
      };
      appendFileSync(log, `${JSON.stringify(line)}\n`);
    }
  }
  if (args.json !== null) {
    const out = resolve(deps.cwd, args.json);
    mkdirSync(dirname(out), { recursive: true });
    const first = summaries[0]!.scored;
    const report = {
      eval: args.name,
      split,
      items: first.items,
      threw: first.threw,
      passed,
      metrics: first.metrics,
      ...(first.tagger === null
        ? {}
        : {
            taggers: summaries.map(({ scored, passed: ok }) => ({
              name: scored.tagger,
              items: scored.items,
              threw: scored.threw,
              passed: ok,
              metrics: scored.metrics,
            })),
          }),
    };
    writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  }
  if (stopped) return 2;
  return passed ? 0 : 1;
}
