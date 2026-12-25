import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fixedClock } from '../shared/clock.js';
import {
  EvalSetupError,
  type AiTargetOptions,
  type SameOpeningFn,
  type Tagger,
  type TaggerTarget,
  type TaggerTargetFinish,
} from './contracts.js';
import type { DedupPairLabel, TaggerLabel } from './labels.js';
import type { EvalRegistry } from './registry.js';
import { runEval, type RunDeps } from './runner.js';
import { DESCRIPTION, label, NOT_STATED_TAG, pair, posting, rightAnswer } from './test-labels.js';

/**
 * The runner on real files in a temp folder, with the code under test passed in (nothing is registered
 * yet). Two checks start the real CLI process; they cover only what does not depend on the registry.
 */
let root: string;
let hiddenDir: string;
let out: string[];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'jobfily-evals-'));
  hiddenDir = mkdtempSync(join(tmpdir(), 'jobfily-hidden-'));
  out = [];
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(hiddenDir, { recursive: true, force: true });
});

function deps(registry: EvalRegistry, env: Record<string, string | undefined> = {}): RunDeps {
  return {
    registry,
    root,
    cwd: root,
    env: { JOBFILY_HIDDEN_EVALS_DIR: hiddenDir, ...env },
    clock: fixedClock('2026-12-01T10:00:00Z'),
    gitCommit: () => 'abc1234',
    write: (text) => out.push(text),
  };
}

const output = () => out.join('');

function writeJson(path: string, data: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(data));
}

/** Enough items that every eval 1-3 target has something to count. */
function tuneSet(): TaggerLabel[] {
  return [
    ...Array.from({ length: 5 }, () => label()),
    ...Array.from({ length: 5 }, () => label({ yearsMin: NOT_STATED_TAG })),
    ...Array.from({ length: 5 }, (_, i) =>
      label({
        input: posting(`vet${i}`, 'Senior Mobile Veterinarian'),
        role: { value: 'not_developer', evidence: 'Mobile Veterinarian' },
      }),
    ),
  ];
}

/** A tagger that gives each posting its label's answer: the "code under test" a passing run needs. */
function taggerFor(labels: TaggerLabel[]): Tagger {
  const byId = new Map(labels.map((l) => [l.input.externalId, l]));
  return (input) => rightAnswer(byId.get(input.externalId)!);
}

const tune = (name: string) => join(root, 'evals', name, 'tune.json');

describe('pnpm eval tagger', () => {
  it('prints each number with its target and PASS, and exits 0 when every target is met', async () => {
    const labels = tuneSet();
    writeJson(tune('tagger'), labels);
    expect(await runEval(['tagger'], deps({ tagger: taggerFor(labels) }))).toBe(0);
    const text = output();
    expect(text).toMatch(/role: overall\s+100\.0%\s+>= 90%\s+PASS\s+15\/15/);
    expect(text).toMatch(/role: non-developer kept\s+0\.0%\s+<= 2%\s+PASS\s+0\/5/);
    expect(text).toMatch(/years: made up\s+0\.0%\s+<= 0%\s+PASS/);
    expect(text).toMatch(/skills: recall\s+100\.0%\s+>= 85%\s+PASS\s+30\/30/);
    expect(text).toMatch(/role: backend\s+100\.0%\s+>= 80%\s+PASS\s+10\/10/);
    expect(text).toMatch(/role: frontend\s+-\s+>= 80%\s+NOT JUDGED\s+0\/0, fewer than 5 items/);
    expect(text).not.toContain('FAIL');
    expect(text).toContain('tagger (tune, 15 items): PASS');
  });

  it('exits 1 with FAIL rows when the tagger answers every posting with an empty object', async () => {
    writeJson(tune('tagger'), tuneSet());
    expect(await runEval(['tagger'], deps({ tagger: (() => ({})) as unknown as Tagger }))).toBe(1);
    expect(output()).toMatch(/role: overall\s+0\.0%\s+>= 90%\s+FAIL\s+0\/15/);
    expect(output()).toContain('tagger (tune, 15 items): FAIL');
  });

  it('a tagger that throws on one posting is scored as no answer there, and the run still finishes', async () => {
    const labels = tuneSet();
    writeJson(tune('tagger'), labels);
    const good = taggerFor(labels);
    const tagger: Tagger = (input) => {
      if (input.externalId === labels[0]!.input.externalId) throw new Error('boom');
      return good(input);
    };
    expect(await runEval(['tagger'], deps({ tagger }))).toBe(1);
    expect(output()).toMatch(/role: overall\s+93\.3%\s+>= 90%\s+PASS\s+14\/15/);
    expect(output()).toContain('1 item threw');
  });

  it('refuses to run with a clear message until a tagger is registered', async () => {
    writeJson(tune('tagger'), tuneSet());
    expect(await runEval(['tagger'], deps({}))).toBe(2);
    expect(output()).toContain('no tagger registered yet');
  });

  it('says where the tune set should be when it is missing', async () => {
    expect(await runEval(['tagger'], deps({ tagger: taggerFor([]) }))).toBe(2);
    expect(output()).toContain(`no label file at ${tune('tagger')}`);
  });

  it('refuses a tune set that breaks the label format, naming the field', async () => {
    const bad = tuneSet();
    writeJson(tune('tagger'), [...bad, { ...bad[0], level: { value: 'senior', evidence: null } }]);
    expect(await runEval(['tagger'], deps({ tagger: taggerFor(bad) }))).toBe(2);
    expect(output()).toContain('does not match the label format');
    expect(output()).toContain('level');
  });

  it('refuses a tune set that is not JSON', async () => {
    mkdirSync(dirname(tune('tagger')), { recursive: true });
    writeFileSync(tune('tagger'), '[{');
    expect(await runEval(['tagger'], deps({ tagger: taggerFor([]) }))).toBe(2);
    expect(output()).toContain('is not valid JSON');
  });

  it('reports registry coverage with no target, and lists the labelled skills the registry lacks, most frequent first', async () => {
    const unknown = (id: string, names: string[]) =>
      label({
        input: {
          ...posting(id),
          descriptionText: `${DESCRIPTION} You will also run ${names.join(' and ')}.`,
        },
        skills: [
          { name: 'go', evidence: 'Go' },
          ...names.map((name) => ({ name: name.toLowerCase(), evidence: name })),
        ],
      });
    const labels = [
      ...tuneSet(),
      unknown('ad1', ['Active Directory', 'Burp Suite']),
      unknown('ad2', ['Active Directory']),
    ];
    writeJson(tune('tagger'), labels);
    expect(await runEval(['tagger'], deps({ tagger: taggerFor(labels) }))).toBe(0);
    const text = output();
    expect(text).toMatch(/skills: recall\s+100\.0%\s+>= 85%\s+PASS\s+32\/32/);
    expect(text).toMatch(/skills: registry coverage\s+91\.4%\s+-\s+REPORTED\s+32\/35/);
    expect(text).toContain('labelled skills the registry does not know: 3 (2 names)');
    expect(text).toMatch(/active directory\s+2\n\s+burp suite\s+1\n/);
  });

  it('lists at most the 20 most frequent missing skill names', async () => {
    const names = Array.from({ length: 25 }, (_, i) => `Tool${String(i).padStart(2, '0')}`);
    const labels = [
      ...tuneSet(),
      label({
        input: { ...posting('many'), descriptionText: `${DESCRIPTION} ${names.join(', ')}.` },
        skills: names.map((name) => ({ name: name.toLowerCase(), evidence: name })),
      }),
    ];
    writeJson(tune('tagger'), labels);
    await runEval(['tagger'], deps({ tagger: taggerFor(labels) }));
    expect(output()).toContain('labelled skills the registry does not know: 25 (25 names)');
    expect(output()).toContain('tool19');
    expect(output()).not.toContain('tool20');
  });

  it('an empty tune set fails: nothing scored is never a pass', async () => {
    writeJson(tune('tagger'), []);
    expect(await runEval(['tagger'], deps({ tagger: taggerFor([]) }))).toBe(1);
    expect(output()).toContain('no items to score');
  });
});

describe('pnpm eval dedup', () => {
  const pairs = (): DedupPairLabel[] => [
    ...Array.from({ length: 3 }, () => pair(true)),
    ...Array.from({ length: 3 }, () => pair(false)),
  ];
  /** Answers each pair as labelled. */
  function answerFor(labels: DedupPairLabel[]): SameOpeningFn {
    const same = new Map(labels.map((l) => [`${l.a.externalId}|${l.b.externalId}`, l.sameOpening]));
    return (a, b) => same.get(`${a.externalId}|${b.externalId}`)!;
  }

  it('prints both numbers per 100 pairs and exits 0 when they are met', async () => {
    const labels = pairs();
    writeJson(tune('dedup'), labels);
    expect(await runEval(['dedup'], deps({ sameOpening: answerFor(labels) }))).toBe(0);
    expect(output()).toMatch(
      /dedup: wrong merges\s+0\.0 per 100 pairs\s+<= 1 per 100 pairs\s+PASS\s+0\/6/,
    );
    expect(output()).toContain('dedup (tune, 6 pairs): PASS');
  });

  it('exits 1 when the pair function answers no for everything', async () => {
    writeJson(tune('dedup'), pairs());
    expect(await runEval(['dedup'], deps({ sameOpening: () => false }))).toBe(1);
    expect(output()).toMatch(
      /dedup: missed duplicates\s+50\.0 per 100 pairs\s+<= 5 per 100 pairs\s+FAIL\s+3\/6/,
    );
  });

  it('a pair function that throws is wrong on every pair, and the throws are counted', async () => {
    writeJson(tune('dedup'), pairs());
    const threw = () => {
      throw new Error('no');
    };
    expect(await runEval(['dedup'], deps({ sameOpening: threw }))).toBe(1);
    expect(output()).toMatch(/dedup: wrong merges\s+50\.0 per 100 pairs.*3\/6/);
    expect(output()).toMatch(/dedup: missed duplicates\s+50\.0 per 100 pairs.*3\/6/);
    expect(output()).toContain('6 items threw; scored as no answer');
  });

  it('gives the pair function copies, so it cannot change the labels', async () => {
    const labels = pairs();
    writeJson(tune('dedup'), labels);
    const answer = answerFor(labels);
    const mutate: SameOpeningFn = (a, b) => {
      const same = answer(a, b);
      a.externalId = 'changed';
      b.externalId = 'changed';
      return same;
    };
    expect(await runEval(['dedup'], deps({ sameOpening: mutate }))).toBe(0);
  });

  it('refuses to run until a pair function is registered', async () => {
    writeJson(tune('dedup'), pairs());
    expect(await runEval(['dedup'], deps({}))).toBe(2);
    expect(output()).toContain('no dedup pair function registered yet');
  });
});

describe('--hidden', () => {
  const log = () => join(root, 'evals', 'hidden-runs.log');

  it('refuses to run without JOBFILY_HIDDEN_EVALS_DIR and logs nothing', async () => {
    const labels = tuneSet();
    writeJson(tune('tagger'), labels);
    const d = deps({ tagger: taggerFor(labels) }, { JOBFILY_HIDDEN_EVALS_DIR: undefined });
    expect(await runEval(['tagger', '--hidden'], d)).toBe(2);
    expect(output()).toContain('JOBFILY_HIDDEN_EVALS_DIR');
    expect(existsSync(log())).toBe(false);
  });

  it('scores the hidden file, not the tune file, and appends one line per run to the log', async () => {
    const hidden = tuneSet();
    writeJson(join(hiddenDir, 'tagger', 'hidden.json'), hidden);
    writeJson(tune('tagger'), [label()]);
    const d = deps({ tagger: taggerFor(hidden) });
    expect(await runEval(['tagger', '--hidden'], d)).toBe(0);
    expect(output()).toContain('tagger (hidden, 15 items): PASS');
    expect(await runEval(['tagger', '--hidden'], d)).toBe(0);
    const lines = readFileSync(log(), 'utf8').trim().split('\n');
    expect(lines).toHaveLength(2);
    const entry = JSON.parse(lines[0]!);
    expect(entry).toMatchObject({
      at: '2026-12-01T10:00:00.000Z',
      commit: 'abc1234',
      eval: 'tagger',
      items: 15,
      passed: true,
    });
    expect(entry.scores['role: overall']).toEqual({ hits: 15, total: 15, status: 'PASS' });
  });

  it('logs a failed hidden run too', async () => {
    writeJson(join(hiddenDir, 'dedup', 'hidden.json'), [pair(true)]);
    expect(await runEval(['dedup', '--hidden'], deps({ sameOpening: () => false }))).toBe(1);
    expect(JSON.parse(readFileSync(log(), 'utf8'))).toMatchObject({ eval: 'dedup', passed: false });
  });

  it('prints only totals, never a hidden posting id or title', async () => {
    const hidden = [label({ input: posting('secret-42', 'Secret Backend Engineer') })];
    writeJson(join(hiddenDir, 'tagger', 'hidden.json'), hidden);
    await runEval(['tagger', '--hidden'], deps({ tagger: (() => ({})) as unknown as Tagger }));
    expect(output()).not.toContain('secret-42');
    expect(output()).not.toContain('Secret');
  });

  it('never prints or logs the names of hidden skills the registry lacks, only the coverage counts', async () => {
    const hidden = [
      ...tuneSet(),
      label({
        input: { ...posting('h1'), descriptionText: `${DESCRIPTION} We run Secretskill.` },
        skills: [{ name: 'secretskill', evidence: 'Secretskill' }],
      }),
    ];
    writeJson(join(hiddenDir, 'tagger', 'hidden.json'), hidden);
    const d = deps({ tagger: taggerFor(hidden) });
    await runEval(['tagger', '--hidden', '--json', 'out/hidden.json'], d);
    expect(output()).toMatch(/skills: registry coverage\s+96\.8%\s+-\s+REPORTED\s+30\/31/);
    expect(output()).not.toContain('secretskill');
    expect(readFileSync(log(), 'utf8')).not.toContain('secretskill');
    expect(readFileSync(join(root, 'out', 'hidden.json'), 'utf8')).not.toContain('secretskill');
  });

  it('says where the hidden file should be when it is missing, and logs nothing', async () => {
    const d = deps({ tagger: taggerFor([]) });
    expect(await runEval(['tagger', '--hidden'], d)).toBe(2);
    expect(output()).toContain(`no label file at ${join(hiddenDir, 'tagger', 'hidden.json')}`);
    expect(existsSync(log())).toBe(false);
  });
});

describe('--check', () => {
  const log = () => join(root, 'evals', 'hidden-runs.log');
  const checkFile = (name: string) => join(hiddenDir, name, 'check.json');

  it('scores the check file, not the tune or hidden file, and logs one line naming the split', async () => {
    const check = tuneSet();
    writeJson(checkFile('tagger'), check);
    writeJson(join(hiddenDir, 'tagger', 'hidden.json'), [label()]);
    writeJson(tune('tagger'), [label()]);
    expect(await runEval(['tagger', '--check'], deps({ tagger: taggerFor(check) }))).toBe(0);
    expect(output()).toContain('tagger (check, 15 items): PASS');
    const lines = readFileSync(log(), 'utf8').trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({
      at: '2026-12-01T10:00:00.000Z',
      commit: 'abc1234',
      eval: 'tagger',
      split: 'check',
      items: 15,
      passed: true,
    });
  });

  it('logs a failed check run too', async () => {
    writeJson(checkFile('dedup'), [pair(true)]);
    expect(await runEval(['dedup', '--check'], deps({ sameOpening: () => false }))).toBe(1);
    expect(JSON.parse(readFileSync(log(), 'utf8'))).toMatchObject({
      eval: 'dedup',
      split: 'check',
      passed: false,
    });
  });

  it('never prints or logs a check posting id, title or skill name, only totals', async () => {
    const check = [
      ...tuneSet(),
      label({
        input: {
          ...posting('secret-42', 'Secret Backend Engineer'),
          descriptionText: `${DESCRIPTION} We run Secretskill.`,
        },
        skills: [{ name: 'secretskill', evidence: 'Secretskill' }],
      }),
    ];
    writeJson(checkFile('tagger'), check);
    await runEval(
      ['tagger', '--check', '--json', 'out/check.json'],
      deps({ tagger: taggerFor(check) }),
    );
    expect(output()).toMatch(/skills: registry coverage/);
    for (const text of [
      output(),
      readFileSync(log(), 'utf8'),
      readFileSync(join(root, 'out', 'check.json'), 'utf8'),
    ]) {
      expect(text).not.toContain('secret-42');
      expect(text).not.toContain('Secret');
      expect(text).not.toContain('secretskill');
    }
  });

  it('refuses to run without JOBFILY_HIDDEN_EVALS_DIR, names check.json, and logs nothing', async () => {
    writeJson(tune('tagger'), tuneSet());
    const d = deps({ tagger: taggerFor(tuneSet()) }, { JOBFILY_HIDDEN_EVALS_DIR: undefined });
    expect(await runEval(['tagger', '--check'], d)).toBe(2);
    expect(output()).toContain('JOBFILY_HIDDEN_EVALS_DIR is not set');
    expect(output()).toContain('check.json');
    expect(existsSync(log())).toBe(false);
  });

  it('says where the check file should be when it is missing, and logs nothing', async () => {
    writeJson(join(hiddenDir, 'tagger', 'hidden.json'), tuneSet());
    expect(await runEval(['tagger', '--check'], deps({ tagger: taggerFor([]) }))).toBe(2);
    expect(output()).toContain(`no label file at ${checkFile('tagger')}`);
    expect(existsSync(log())).toBe(false);
  });

  it('--hidden and --check together are a usage error, in either order, and log nothing', async () => {
    const labels = tuneSet();
    writeJson(checkFile('tagger'), labels);
    writeJson(join(hiddenDir, 'tagger', 'hidden.json'), labels);
    for (const argv of [
      ['tagger', '--hidden', '--check'],
      ['tagger', '--check', '--hidden'],
    ]) {
      out = [];
      expect(await runEval(argv, deps({ tagger: taggerFor(labels) }))).toBe(2);
      expect(output()).toContain('usage: pnpm eval tagger|dedup|categories [--hidden|--check]');
    }
    expect(existsSync(log())).toBe(false);
  });
});

describe('--json', () => {
  it('writes the results to the named file for CI, relative to where pnpm was run', async () => {
    const labels = tuneSet();
    writeJson(tune('tagger'), labels);
    expect(
      await runEval(['tagger', '--json', 'out/results.json'], deps({ tagger: taggerFor(labels) })),
    ).toBe(0);
    const results = JSON.parse(readFileSync(join(root, 'out', 'results.json'), 'utf8'));
    expect(results).toMatchObject({
      eval: 'tagger',
      split: 'tune',
      items: 15,
      threw: 0,
      passed: true,
    });
    expect(results.metrics[0]).toMatchObject({
      name: 'role: overall',
      hits: 15,
      total: 15,
      status: 'PASS',
    });
  });

  it('needs a file name', async () => {
    expect(await runEval(['tagger', '--json'], deps({}))).toBe(2);
    expect(output()).toContain(
      'usage: pnpm eval tagger|dedup|categories [--hidden|--check] [--json <file>]',
    );
  });
});

describe('arguments', () => {
  it('refuses an unknown eval or flag with the usage line', async () => {
    for (const argv of [[], ['tagger', 'dedup'], ['shortlist'], ['tagger', '--hiden']]) {
      out = [];
      expect(await runEval(argv, deps({}))).toBe(2);
      expect(output()).toContain(
        'usage: pnpm eval tagger|dedup|categories [--hidden|--check] [--json <file>]',
      );
    }
  });
});

// Each test starts node and compiles the CLI with SWC: 3 s on a quiet Mac, past vitest's 5 s default
// when other test files share the CPU. The child process itself is already capped at 60 s.
describe('the real CLI process', { timeout: 60_000 }, () => {
  const api = join(dirname(fileURLToPath(import.meta.url)), '../..');
  function cli(args: string[]) {
    const env = { ...process.env };
    delete env.JOBFILY_HIDDEN_EVALS_DIR;
    return spawnSync(
      process.execPath,
      [
        '--conditions=development',
        '--import',
        '@swc-node/register/esm-register',
        'src/evals/eval.cli.ts',
        ...args,
      ],
      { cwd: api, env, encoding: 'utf8', timeout: 60_000 },
    );
  }

  it('exits 2 with the usage line when no eval is named', () => {
    const run = cli([]);
    expect(run.status).toBe(2);
    expect(run.stdout).toContain('usage: pnpm eval tagger|dedup|categories');
  });

  it('exits 2 on --check without JOBFILY_HIDDEN_EVALS_DIR', () => {
    const run = cli(['tagger', '--check']);
    expect(run.status).toBe(2);
    expect(run.stdout).toContain('JOBFILY_HIDDEN_EVALS_DIR is not set');
  });

  it('exits 2 on --hidden without JOBFILY_HIDDEN_EVALS_DIR', () => {
    const run = cli(['tagger', '--hidden']);
    expect(run.status).toBe(2);
    expect(run.stdout).toContain('JOBFILY_HIDDEN_EVALS_DIR is not set');
  });
});

describe('pnpm eval tagger with the AI tagger', () => {
  /** A stand-in AI target: the label's answer plus how a routed AI tagger would have got it. */
  function aiTarget(
    labels: TaggerLabel[],
    finish: TaggerTargetFinish = { cannotRun: null },
    change: (l: TaggerLabel) => Record<string, unknown> = () => ({}),
  ) {
    const byId = new Map(labels.map((l) => [l.input.externalId, l]));
    const seen: AiTargetOptions[] = [];
    const factory = (options: AiTargetOptions): TaggerTarget => {
      seen.push(options);
      return {
        title: 'ai tagger (stand-in)',
        costSource: 'API list-price equivalent (stand-in)',
        tag: async (input) => {
          const l = byId.get(input.externalId)!;
          const developer = l.role.value !== 'not_developer';
          return {
            ...rightAnswer(l),
            path: developer ? 'full_read' : 'title_check_only',
            fallback: null,
            calls: [
              {
                kind: 'read',
                usage: {
                  inputTokens: 2000,
                  cachedInputTokens: 0,
                  outputTokens: 100,
                  costUsd: 0.001,
                },
              },
            ],
            ...change(l),
          };
        },
        finish: () => finish,
      };
    };
    return { factory, seen };
  }

  it('scores the code tagger and the AI tagger, each against the targets, with routing and cost', async () => {
    const labels = tuneSet();
    writeJson(tune('tagger'), labels);
    const ai = aiTarget(labels);
    expect(
      await runEval(['tagger'], deps({ tagger: taggerFor(labels), aiTagger: ai.factory })),
    ).toBe(0);
    const text = output();
    expect(text).toContain('tagger (tune, 15 items): PASS');
    expect(text).toContain('tagger ai (tune, 15 items): PASS');
    expect(text).toContain('ai tagger (stand-in)');
    expect(text).toMatch(
      /routing: developer jobs kept out of the full read\s+0\.0%\s+-\s+REPORTED\s+0\/10/,
    );
    expect(text).toMatch(/eval 12: stored tags failing the quote check\s+0\.0%\s+<= 0%\s+PASS/);
    expect(text).toMatch(/full_read\s+10 postings/);
    expect(ai.seen[0]).toMatchObject({
      mode: 'ai',
      record: false,
      repliesDir: join(root, 'evals', 'tagger', 'replies'),
    });
  });

  it('lists the developer postings the model drops by id on tune, and fails the run on any', async () => {
    const labels = tuneSet();
    writeJson(tune('tagger'), labels);
    writeJson(join(hiddenDir, 'tagger', 'hidden.json'), labels);
    const developer = labels.find((l) => l.role.value !== 'not_developer')!;
    const ai = aiTarget(labels, { cannotRun: null }, (l) =>
      l.id === developer.id
        ? { role: { value: 'not_developer', evidence: developer.role.evidence } }
        : {},
    );
    const registry = { tagger: taggerFor(labels), aiTagger: ai.factory };
    expect(await runEval(['tagger', '--tagger', 'ai'], deps(registry))).toBe(1);
    expect(output()).toMatch(
      /developer jobs the model drops \(final role not a developer role\)\s+10\.0%\s+<= 0%\s+FAIL\s+1\/10/,
    );
    expect(output()).toContain(`developer postings the model drops: ${developer.id}`);
    out = [];
    await runEval(['tagger', '--tagger', 'ai', '--hidden'], deps(registry));
    expect(output()).not.toContain(developer.id);
  });

  it('--tagger picks one tagger', async () => {
    const labels = tuneSet();
    writeJson(tune('tagger'), labels);
    const ai = aiTarget(labels);
    const registry = { tagger: taggerFor(labels), aiTagger: ai.factory };
    expect(await runEval(['tagger', '--tagger', 'code'], deps(registry))).toBe(0);
    expect(output()).not.toContain('tagger ai');
    expect(ai.seen).toHaveLength(0);
    out = [];
    expect(await runEval(['tagger', '--tagger', 'ai-only'], deps(registry))).toBe(0);
    expect(output()).toContain('tagger ai-only (tune, 15 items): PASS');
    expect(output()).not.toContain('tagger (tune');
    expect(ai.seen[0]!.mode).toBe('ai-only');
  });

  it('a missing recorded reply stops the run (exit 2) instead of calling a model', async () => {
    const labels = tuneSet();
    writeJson(tune('tagger'), labels);
    const ai = aiTarget(labels, { cannotRun: '3 recorded replies are missing' });
    expect(
      await runEval(['tagger'], deps({ tagger: taggerFor(labels), aiTagger: ai.factory })),
    ).toBe(2);
    expect(output()).toContain('3 recorded replies are missing');
    expect(output()).not.toContain('tagger ai (tune, 15 items): PASS');
    // The code tagger's numbers are still shown: CI's report keeps them when replies are missing.
    expect(output()).toContain('tagger (tune, 15 items): PASS');
  });

  it('--record and --max-usd reach the AI tagger; a hidden run keeps its replies in the hidden folder', async () => {
    const labels = tuneSet();
    writeJson(tune('tagger'), labels);
    writeJson(join(hiddenDir, 'tagger', 'hidden.json'), labels);
    const ai = aiTarget(labels);
    const registry = { tagger: taggerFor(labels), aiTagger: ai.factory };
    await runEval(['tagger', '--tagger', 'ai', '--record', '--max-usd', '0.5'], deps(registry));
    expect(ai.seen[0]).toMatchObject({ record: true, maxUsd: 0.5 });
    await runEval(['tagger', '--tagger', 'ai', '--hidden'], deps(registry));
    expect(ai.seen[1]).toMatchObject({ repliesDir: join(hiddenDir, 'tagger', 'replies') });
  });

  it('a check run keeps its replies in the outside folder and never lists dropped developer ids', async () => {
    const labels = tuneSet();
    writeJson(tune('tagger'), labels);
    writeJson(join(hiddenDir, 'tagger', 'check.json'), labels);
    const developer = labels.find((l) => l.role.value !== 'not_developer')!;
    const ai = aiTarget(labels, { cannotRun: null }, (l) =>
      l.id === developer.id
        ? { role: { value: 'not_developer', evidence: developer.role.evidence } }
        : {},
    );
    const registry = { tagger: taggerFor(labels), aiTagger: ai.factory };
    expect(await runEval(['tagger', '--tagger', 'ai', '--check'], deps(registry))).toBe(1);
    expect(ai.seen[0]).toMatchObject({ repliesDir: join(hiddenDir, 'tagger', 'replies') });
    expect(output()).toContain('tagger ai (check, 15 items): FAIL');
    expect(output()).not.toContain(developer.id);
    expect(output()).not.toContain('developer postings the model drops:');
    const entry = JSON.parse(readFileSync(join(root, 'evals', 'hidden-runs.log'), 'utf8'));
    expect(entry).toMatchObject({ tagger: 'ai', split: 'check', passed: false });
  });

  it('the spend cap defaults to $1 and must be a positive number', async () => {
    const labels = tuneSet();
    writeJson(tune('tagger'), labels);
    const ai = aiTarget(labels);
    const registry = { tagger: taggerFor(labels), aiTagger: ai.factory };
    await runEval(['tagger', '--tagger', 'ai'], deps(registry));
    expect(ai.seen[0]!.maxUsd).toBe(1);
    for (const bad of ['0', '-1', 'lots']) {
      out = [];
      expect(await runEval(['tagger', '--max-usd', bad], deps(registry))).toBe(2);
      expect(output()).toContain('usage:');
    }
  });

  it('an AI tagger that cannot start (say, --record with no key) exits 2 with its reason', async () => {
    const labels = tuneSet();
    writeJson(tune('tagger'), labels);
    const aiTagger = () => {
      throw new EvalSetupError('the model cannot be recorded here');
    };
    expect(
      await runEval(['tagger', '--record'], deps({ tagger: taggerFor(labels), aiTagger })),
    ).toBe(2);
    expect(output()).toContain('the model cannot be recorded here');
  });

  it('asks for the AI tagger by name when it is not registered', async () => {
    writeJson(tune('tagger'), tuneSet());
    expect(await runEval(['tagger', '--tagger', 'ai'], deps({}))).toBe(2);
    expect(output()).toContain('no AI tagger registered');
  });

  it('--sample N scores N items spread over the whole set', async () => {
    const labels = tuneSet();
    writeJson(tune('tagger'), labels);
    expect(await runEval(['tagger', '--sample', '5'], deps({ tagger: taggerFor(labels) }))).toBe(0);
    expect(output()).toContain('tagger (tune, 5 items)');
    // every third item: 2 developer postings with years, 2 without, 1 veterinarian
    expect(output()).toMatch(/role: non-developer kept\s+0\.0%\s+<= 2%\s+PASS\s+0\/1/);
  });

  it('--json lists every tagger that ran', async () => {
    const labels = tuneSet();
    writeJson(tune('tagger'), labels);
    const ai = aiTarget(labels);
    await runEval(
      ['tagger', '--json', 'out/r.json'],
      deps({ tagger: taggerFor(labels), aiTagger: ai.factory }),
    );
    const results = JSON.parse(readFileSync(join(root, 'out', 'r.json'), 'utf8'));
    expect(results.taggers.map((t: { name: string }) => t.name)).toEqual(['code', 'ai']);
    expect(results.taggers[1]).toMatchObject({ items: 15, passed: true });
  });

  it('a hidden run logs one line per tagger, naming it', async () => {
    const labels = tuneSet();
    writeJson(join(hiddenDir, 'tagger', 'hidden.json'), labels);
    const ai = aiTarget(labels);
    await runEval(
      ['tagger', '--hidden'],
      deps({ tagger: taggerFor(labels), aiTagger: ai.factory }),
    );
    const lines = readFileSync(join(root, 'evals', 'hidden-runs.log'), 'utf8')
      .trim()
      .split('\n');
    expect(lines.map((l) => JSON.parse(l).tagger)).toEqual(['code', 'ai']);
  });
});
