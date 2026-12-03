import { describe, expect, it } from 'vitest';
import type { TaggerLabel } from './labels.js';
import type { Metric } from './score-metric.js';
import { costLines, droppedDevelopers, keptOut, scoreRouting } from './score-routing.js';
import type { TaggerCase } from './score-tagger.js';
import { label, posting, rightAnswer } from './test-labels.js';

function metric(metrics: Metric[], name: string): Metric {
  const found = metrics.find((m) => m.name === name);
  if (!found) throw new Error(`no metric "${name}" in ${metrics.map((m) => m.name).join(', ')}`);
  return found;
}
const counts = (m: Metric) => [m.hits, m.total, m.status];

const usage = (
  inputTokens: number,
  outputTokens: number,
  cachedInputTokens = 0,
  costUsd: number | undefined = undefined,
) => ({
  inputTokens,
  cachedInputTokens,
  outputTokens,
  ...(costUsd === undefined ? {} : { costUsd }),
});

const SOURCE = 'API list-price equivalent, as the CLI reports it';

const vet = () =>
  label({
    input: posting(String(Math.random()), 'Senior Mobile Veterinarian'),
    role: { value: 'not_developer', evidence: 'Mobile Veterinarian' },
  });

/** The label's own tags, plus how the AI tagger got them. */
function routed(l: TaggerLabel, route: Record<string, unknown>): TaggerCase {
  return { label: l, answer: { ...rightAnswer(l), fallback: null, calls: [], ...route } };
}

describe('routing numbers', () => {
  it('counts developer jobs kept out of the full read (the miss no later step can see)', () => {
    const cases = [
      routed(label(), { path: 'full_read' }),
      routed(label(), { path: 'title_check_only', titleVerdict: 'not_developer' }),
      routed(label(), { path: 'title_check_then_full_read', titleVerdict: 'unsure' }),
      routed(vet(), { path: 'title_check_only', titleVerdict: 'not_developer' }),
    ];
    const metrics = scoreRouting(cases);
    expect(counts(metric(metrics, 'routing: developer jobs kept out of the full read'))).toEqual([
      1,
      3,
      'REPORTED',
    ]);
    expect(counts(metric(metrics, 'routing: non-developer jobs given a full read'))).toEqual([
      0,
      1,
      'REPORTED',
    ]);
    expect(keptOut(cases)).toEqual([cases[1]!.label.id]);
  });

  it('measures the title check alone on every posting, when the eval ran it', () => {
    const cases = [
      routed(label(), { path: 'full_read', auditTitle: 'developer' }),
      routed(label(), { path: 'full_read', auditTitle: 'not_developer' }),
      routed(vet(), { path: 'title_check_only', auditTitle: 'unsure' }),
      routed(vet(), { path: 'title_check_only', auditTitle: 'not_developer' }),
    ];
    const metrics = scoreRouting(cases);
    expect(
      counts(metric(metrics, 'title check alone: developer jobs called not developer')),
    ).toEqual([1, 2, 'REPORTED']);
    expect(
      counts(metric(metrics, 'title check alone: non-developer jobs sent on to a full read')),
    ).toEqual([1, 2, 'REPORTED']);
  });

  it('a title check with no valid answer counts as keeping the job out, as production would', () => {
    const cases = [
      routed(label(), { path: 'full_read', auditTitle: null }),
      routed(vet(), { path: 'title_check_only', auditTitle: null }),
    ];
    const metrics = scoreRouting(cases);
    expect(
      counts(metric(metrics, 'title check alone: developer jobs called not developer')),
    ).toEqual([1, 1, 'REPORTED']);
    expect(
      counts(metric(metrics, 'title check alone: non-developer jobs sent on to a full read')),
    ).toEqual([0, 1, 'REPORTED']);
  });

  it('counts postings that fell back to the code tags', () => {
    const cases = [
      routed(label(), { path: 'full_read', fallback: 'model_error' }),
      routed(label(), { path: 'full_read' }),
      routed(label(), { path: 'full_read' }),
    ];
    expect(counts(metric(scoreRouting(cases), 'fallbacks to code tags'))).toEqual([
      1,
      3,
      'REPORTED',
    ]);
  });

  it('eval 12: every stored tag must pass the quote check; one that does not fails the run', () => {
    const good = routed(label(), { path: 'full_read' });
    expect(
      counts(metric(scoreRouting([good]), 'eval 12: stored tags failing the quote check')),
    ).toEqual([0, 7, 'PASS']);
    const l = label();
    const bad = routed(l, {
      path: 'full_read',
      role: { value: 'backend', evidence: 'Rust Wizard' },
      skills: [{ name: 'kubernetes', evidence: 'Go' }, ...l.skills],
    });
    expect(
      counts(metric(scoreRouting([bad]), 'eval 12: stored tags failing the quote check')),
    ).toEqual([2, 8, 'FAIL']);
  });

  it('a non-developer job that got a full read is counted, and only answers with a title check are audited', () => {
    const cases = [
      routed(vet(), { path: 'title_check_then_full_read', auditTitle: 'developer' }),
      routed(vet(), { path: 'title_check_only', auditTitle: 'not_developer' }),
      routed(vet(), { path: 'title_check_only' }),
      routed(label(), { path: 'full_read', auditTitle: 'developer' }),
      routed(label(), { path: 'full_read', auditTitle: 'developer' }),
      routed(label(), { path: 'full_read', auditTitle: 'not_developer' }),
    ];
    const metrics = scoreRouting(cases);
    expect(counts(metric(metrics, 'routing: non-developer jobs given a full read'))).toEqual([
      1,
      3,
      'REPORTED',
    ]);
    expect(
      counts(metric(metrics, 'title check alone: developer jobs called not developer')),
    ).toEqual([1, 3, 'REPORTED']);
    expect(
      counts(metric(metrics, 'title check alone: non-developer jobs sent on to a full read')),
    ).toEqual([1, 2, 'REPORTED']);
  });

  it('a skill with no name string fails the quote check', () => {
    const l = label();
    const bad = routed(l, { path: 'full_read', skills: [{ name: 7, evidence: 'Go' }] });
    expect(
      counts(metric(scoreRouting([bad]), 'eval 12: stored tags failing the quote check')),
    ).toEqual([1, 6, 'FAIL']);
  });

  it('an answer with an unknown path is not counted in any route number', () => {
    const metrics = scoreRouting([routed(label(), { path: 'teleport' })]);
    expect(metric(metrics, 'fallbacks to code tags').total).toBe(0);
  });

  it('an answer with no route information is not counted in any route number', () => {
    const metrics = scoreRouting([{ label: label(), answer: null }]);
    expect(metric(metrics, 'routing: developer jobs kept out of the full read').total).toBe(0);
  });
});

describe('developer jobs the model drops', () => {
  const NAME = 'developer jobs the model drops (final role not a developer role)';
  const dropped = (l: TaggerLabel, route: Record<string, unknown>) =>
    routed(l, { ...route, role: { value: 'not_developer', evidence: 'Engineer' } });

  it('counts developer postings whose final role says not developer, on any path, and lists them', () => {
    const cases = [
      routed(label(), { path: 'full_read' }),
      dropped(label(), { path: 'full_read' }),
      dropped(label(), { path: 'title_check_only', titleVerdict: 'not_developer' }),
      dropped(label(), { path: 'title_check_then_full_read', titleVerdict: 'unsure' }),
      routed(vet(), { path: 'title_check_only', titleVerdict: 'not_developer' }),
    ];
    const metrics = scoreRouting(cases);
    expect(counts(metric(metrics, NAME))).toEqual([3, 4, 'FAIL']);
    expect(metric(metrics, NAME).target).toEqual({ op: '<=', percent: 0 });
    expect(droppedDevelopers(cases)).toEqual([1, 2, 3].map((i) => cases[i]!.label.id));
  });

  it('a developer posting left with no role, or no answer at all, is dropped too: no shortlist finds it', () => {
    const cases = [
      routed(label(), { path: 'full_read', role: { value: 'not_stated', evidence: null } }),
      { label: label(), answer: undefined },
    ];
    expect(counts(metric(scoreRouting(cases), NAME))).toEqual([2, 2, 'FAIL']);
    expect(droppedDevelopers(cases)).toHaveLength(2);
  });

  it('an answer whose role is null is dropped, not a crash', () => {
    const cases = [routed(label(), { path: 'full_read', role: null })];
    expect(droppedDevelopers(cases)).toEqual([cases[0]!.label.id]);
  });

  it('passes at 0, and never counts a non-developer posting', () => {
    const cases = [
      routed(label(), { path: 'full_read' }),
      routed(label({ role: { value: 'frontend', evidence: 'Engineer' } }), { path: 'full_read' }),
      routed(vet(), { path: 'title_check_only' }),
      routed(vet(), { path: 'full_read', role: { value: 'backend', evidence: 'Mobile' } }),
    ];
    expect(counts(metric(scoreRouting(cases), NAME))).toEqual([0, 2, 'PASS']);
    expect(droppedDevelopers(cases)).toEqual([]);
  });
});

describe('cost per 1,000 postings', () => {
  it('reports tokens per path, and cost per 1,000 from the cost the model reported for each call', () => {
    const cases = [
      routed(label(), {
        path: 'full_read',
        calls: [{ kind: 'read', usage: usage(3000, 200, 2000, 0.0006) }],
      }),
      routed(label(), {
        path: 'full_read',
        calls: [{ kind: 'read', usage: usage(1000, 100, 0, 0.0004) }],
      }),
      routed(vet(), {
        path: 'title_check_only',
        calls: [{ kind: 'title', usage: usage(200, 5, 0, 0.00005) }],
      }),
    ];
    const text = costLines(cases, SOURCE).join('\n');
    // full read: $0.001 over 2 postings = $0.0005 per posting = $0.500 per 1,000.
    expect(text).toMatch(
      /full_read\s+2 postings\s+2000 in \(1000 cached\)\s+150 out\s+\$0\.500 per 1,000/,
    );
    expect(text).toMatch(
      /title_check_only\s+1 posting\s+200 in \(0 cached\)\s+5 out\s+\$0\.050 per 1,000/,
    );
    expect(text).toMatch(/all paths\s+3 postings.*\$0\.350 per 1,000/);
    expect(text).toContain(SOURCE);
  });

  it('says how many calls reported no cost, so a cost per 1,000 is never quietly too low', () => {
    const cases = [
      routed(label(), {
        path: 'full_read',
        calls: [
          { kind: 'read', usage: usage(1000, 100, 0, 0.0004) },
          { kind: 'read', usage: usage(1000, 100) },
        ],
      }),
    ];
    const line = costLines(cases, SOURCE).find((l) => l.includes('full_read'))!;
    expect(line).toMatch(/\$0\.400 per 1,000 \(1 call reported no cost\)/);
  });

  it('a path whose every call reported a cost carries no note, and several uncosted calls are counted', () => {
    const costed = [
      routed(label(), {
        path: 'full_read',
        calls: [{ kind: 'read', usage: usage(1000, 100, 0, 0.0004) }],
      }),
    ];
    expect(costLines(costed, SOURCE).find((l) => l.includes('full_read'))).toMatch(
      /\$0\.400 per 1,000$/,
    );
    const uncosted = [
      routed(label(), {
        path: 'full_read',
        calls: [
          { kind: 'read', usage: usage(1000, 100) },
          { kind: 'read', usage: usage(1000, 100) },
        ],
      }),
    ];
    expect(costLines(uncosted, SOURCE).find((l) => l.includes('full_read'))).toMatch(
      /\(2 calls reported no cost\)$/,
    );
  });

  it('a cost figure that is not a number makes the usage malformed, so it is ignored', () => {
    const cases = [
      routed(label(), {
        path: 'full_read',
        calls: [
          { kind: 'read', usage: usage(1000, 100, 0, 0.0004) },
          { kind: 'read', usage: { ...usage(5000, 500), costUsd: 'free' } },
          { kind: 'read', usage: { ...usage(5000, 500), costUsd: Infinity } },
        ],
      }),
    ];
    expect(costLines(cases, SOURCE).find((l) => l.includes('full_read'))).toMatch(
      /1000 in \(0 cached\)\s+100 out\s+\$0\.400 per 1,000$/,
    );
  });

  it('a path with no postings says so, and the title check line is left out when it did not run', () => {
    const cases = [
      routed(label(), { path: 'full_read', calls: [{ kind: 'read', usage: usage(1000, 100) }] }),
    ];
    const lines = costLines(cases, SOURCE);
    expect(lines).toContain(`  ${'title_check_only'.padEnd(28)}  0 postings`);
    expect(lines.join('\n')).not.toContain('title check alone');
    expect(lines.find((l) => l.includes('full_read'))).toMatch(/ {2}1 posting {5}/);
  });

  it('usage that is not a number is ignored, wherever it sits', () => {
    const cases = [
      routed(label(), {
        path: 'full_read',
        calls: [
          { kind: 'read', usage: usage(1000, 100) },
          { kind: 'read', usage: { inputTokens: 'lots', cachedInputTokens: 0, outputTokens: 1 } },
          { kind: 'read', usage: { inputTokens: 5, cachedInputTokens: 0, outputTokens: NaN } },
          null,
        ],
        auditUsage: [usage(200, 5), { inputTokens: 1 }, null],
      }),
    ];
    const text = costLines(cases, SOURCE).join('\n');
    expect(text).toMatch(/all paths\s+1 posting\s+1000 in \(0 cached\)\s+100 out/);
    expect(text).toMatch(/title check alone\s+1 posting\s+200 in/);
  });

  it('counts the title-check audit calls apart from the routed calls', () => {
    const cases = [
      routed(label(), {
        path: 'full_read',
        calls: [{ kind: 'read', usage: usage(1000, 100) }],
        auditUsage: [usage(200, 5)],
      }),
    ];
    const text = costLines(cases, SOURCE).join('\n');
    expect(text).toMatch(/title check alone\s+1 posting\s+200 in \(0 cached\)\s+5 out/);
    expect(text).toMatch(/all paths\s+1 posting\s+1000 in/);
  });
});
