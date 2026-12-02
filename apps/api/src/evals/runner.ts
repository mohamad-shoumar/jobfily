import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import type { Clock } from '../shared/clock.js';
import { DedupLabelFile, TaggerLabelFile, type TaggerLabel } from './labels.js';
import type { EvalRegistry } from './registry.js';
import { renderTable } from './report.js';
import { scoreDedup, type DedupCase } from './score-dedup.js';
import { failed, type Metric } from './score-metric.js';
import { missingSkills, scoreTagger, type TaggerCase } from './score-tagger.js';

/**
 * `pnpm eval tagger|dedup [--hidden] [--json <file>]`. Reads the labels, runs the registered code on
 * every item, prints a table of numbers against their targets. Exit 0 = every judged target met,
 * 1 = a target failed, 2 = it could not run (bad arguments, no labels, nothing registered).
 *
 * --hidden reads $JOBFILY_HIDDEN_EVALS_DIR/<name>/hidden.json (outside the repo), prints totals only,
 * and appends one line to evals/hidden-runs.log, so every look at the hidden split is on record.
 * A tune run also prints notes drawn from the labels themselves; a hidden run never does.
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

const EVALS = ['tagger', 'dedup'] as const;
type EvalName = (typeof EVALS)[number];

export const USAGE = 'usage: pnpm eval tagger|dedup [--hidden] [--json <file>]';
const HIDDEN_ENV = 'JOBFILY_HIDDEN_EVALS_DIR';

interface Args {
  name: EvalName;
  hidden: boolean;
  json: string | null;
}

/** Thrown for anything that stops the eval before it scores: exit 2 with this message. */
class CannotRun extends Error {}

function parseArgs(argv: string[]): Args | null {
  let name: EvalName | null = null;
  let hidden = false;
  let json: string | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--hidden') hidden = true;
    else if (arg === '--json') {
      const path = argv[(i += 1)];
      if (path === undefined || path.startsWith('--')) return null;
      json = path;
    } else if (name === null && (EVALS as readonly string[]).includes(arg)) name = arg as EvalName;
    else return null;
  }
  return name === null ? null : { name, hidden, json };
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

interface Scored {
  items: number;
  noun: string;
  threw: number;
  metrics: Metric[];
  /** Lines quoting the labels (skill names, say): printed on the tune split only. */
  labelNotes: string[];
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

function scoreTaggerFile(file: string, deps: RunDeps): Scored {
  const tagger = deps.registry.tagger;
  if (!tagger)
    throw new CannotRun('no tagger registered yet: add it to apps/api/src/evals/registry.ts');
  const labels = loadLabels(file, TaggerLabelFile);
  let threw = 0;
  const cases = labels.map((label): TaggerCase => ({
    label,
    answer: attempt(
      () => tagger(structuredClone(label.input)),
      () => (threw += 1),
    ),
  }));
  return {
    items: labels.length,
    noun: 'items',
    threw,
    metrics: scoreTagger(cases),
    labelNotes: missingSkillNotes(labels),
  };
}

function scoreDedupFile(file: string, deps: RunDeps): Scored {
  const dedupKey = deps.registry.dedupKey;
  if (!dedupKey)
    throw new CannotRun('no dedup key registered yet: add it to apps/api/src/evals/registry.ts');
  const labels = loadLabels(file, DedupLabelFile);
  let threw = 0;
  const key = (posting: DedupCase['label']['a']) =>
    attempt(
      () => dedupKey(structuredClone(posting)),
      () => (threw += 1),
    );
  const cases = labels.map((label): DedupCase => ({
    label,
    keyA: key(label.a),
    keyB: key(label.b),
  }));
  return { items: labels.length, noun: 'pairs', threw, metrics: scoreDedup(cases), labelNotes: [] };
}

function labelFile(args: Args, deps: RunDeps): string {
  if (!args.hidden) return join(deps.root, 'evals', args.name, 'tune.json');
  const dir = deps.env[HIDDEN_ENV];
  if (!dir) {
    throw new CannotRun(
      `${HIDDEN_ENV} is not set: --hidden reads $${HIDDEN_ENV}/${args.name}/hidden.json, kept outside the repo`,
    );
  }
  return join(dir, args.name, 'hidden.json');
}

export async function runEval(argv: string[], deps: RunDeps): Promise<number> {
  const say = (text: string) => deps.write(`${text}\n`);
  const args = parseArgs(argv);
  if (!args) {
    say(USAGE);
    return 2;
  }
  let scored: Scored;
  try {
    const file = labelFile(args, deps);
    scored = args.name === 'tagger' ? scoreTaggerFile(file, deps) : scoreDedupFile(file, deps);
  } catch (error) {
    if (!(error instanceof CannotRun)) throw error;
    say(error.message);
    return 2;
  }

  const split = args.hidden ? 'hidden' : 'tune';
  const passed = !failed(scored.metrics);
  say(renderTable(scored.metrics));
  say('');
  if (!args.hidden && scored.labelNotes.length > 0) {
    for (const line of scored.labelNotes) say(line);
    say('');
  }
  if (scored.threw > 0)
    say(`${scored.threw} ${scored.threw === 1 ? 'item' : 'items'} threw; scored as no answer`);
  say(`${args.name} (${split}, ${scored.items} ${scored.noun}): ${passed ? 'PASS' : 'FAIL'}`);

  const summary = { eval: args.name, split, items: scored.items, threw: scored.threw, passed };
  if (args.hidden) {
    const scores = Object.fromEntries(
      scored.metrics.map((m) => [m.name, { hits: m.hits, total: m.total, status: m.status }]),
    );
    const line = {
      at: deps.clock.now().toISOString(),
      commit: deps.gitCommit(),
      ...summary,
      scores,
    };
    const log = join(deps.root, 'evals', 'hidden-runs.log');
    mkdirSync(dirname(log), { recursive: true });
    appendFileSync(log, `${JSON.stringify(line)}\n`);
  }
  if (args.json !== null) {
    const out = resolve(deps.cwd, args.json);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${JSON.stringify({ ...summary, metrics: scored.metrics }, null, 2)}\n`);
  }
  return passed ? 0 : 1;
}
