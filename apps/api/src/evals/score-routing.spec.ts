import { describe, expect, it } from 'vitest';
import { DEEPSEEK_FLASH_PEAK } from '../modules/catalog/infrastructure/ai/price.js';
import type { TaggerLabel } from './labels.js';
import type { Metric } from './score-metric.js';
import { costLines, keptOut, scoreRouting } from './score-routing.js';
import type { TaggerCase } from './score-tagger.js';
import { label, posting, rightAnswer } from './test-labels.js';

function metric(metrics: Metric[], name: string): Metric {
  const found = metrics.find((m) => m.name === name);
  if (!found) throw new Error(`no metric "${name}" in ${metrics.map((m) => m.name).join(', ')}`);
  return found;
}
const counts = (m: Metric) => [m.hits, m.total, m.status];

const usage = (inputTokens: number, outputTokens: number, cachedInputTokens = 0) => ({
  inputTokens,
  cachedInputTokens,
  outputTokens,
});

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

describe('cost per 1,000 postings', () => {
  it('reports tokens and cost for each path at the given price', () => {
    const cases = [
      routed(label(), {
        path: 'full_read',
        calls: [{ kind: 'read', usage: usage(3000, 200, 2000) }],
      }),
      routed(label(), { path: 'full_read', calls: [{ kind: 'read', usage: usage(1000, 100) }] }),
      routed(vet(), { path: 'title_check_only', calls: [{ kind: 'title', usage: usage(200, 5) }] }),
    ];
    const text = costLines(cases, DEEPSEEK_FLASH_PEAK).join('\n');
    // full read: mean 2000 in (1000 cached), 150 out per posting:
    // (1000 * 0.3 + 1000 * 0.006 + 150 * 1.2) / 1e6 = $0.000486 per posting = $0.486 per 1,000.
    expect(text).toMatch(
      /full_read\s+2 postings\s+2000 in \(1000 cached\)\s+150 out\s+\$0\.486 per 1,000/,
    );
    // title check only: (200 * 0.3 + 5 * 1.2) / 1e6 = $0.000066 = $0.066 per 1,000.
    expect(text).toMatch(
      /title_check_only\s+1 posting\s+200 in \(0 cached\)\s+5 out\s+\$0\.066 per 1,000/,
    );
    expect(text).toContain(DEEPSEEK_FLASH_PEAK.source);
  });

  it('a path with no postings says so, and the title check line is left out when it did not run', () => {
    const cases = [
      routed(label(), { path: 'full_read', calls: [{ kind: 'read', usage: usage(1000, 100) }] }),
    ];
    const lines = costLines(cases, DEEPSEEK_FLASH_PEAK);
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
    const text = costLines(cases, DEEPSEEK_FLASH_PEAK).join('\n');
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
    const text = costLines(cases, DEEPSEEK_FLASH_PEAK).join('\n');
    expect(text).toMatch(/title check alone\s+1 posting\s+200 in \(0 cached\)\s+5 out/);
    expect(text).toMatch(/all paths\s+1 posting\s+1000 in/);
  });
});
