import { describe, expect, it } from 'vitest';
import { ROLES } from '../modules/catalog/domain/taxonomy.js';
import { TaggerLabelFile, type TaggerLabel } from './labels.js';
import { failed, type Metric } from './score-metric.js';
import {
  scoreLevelYearsPlace,
  scoreRole,
  scoreSkills,
  scoreTagger,
  type TaggerCase,
} from './score-tagger.js';
import {
  DESCRIPTION,
  label,
  NOT_STATED_TAG,
  posting,
  readRepoFile,
  rightAnswer,
} from './test-labels.js';

function metric(metrics: Metric[], name: string): Metric {
  const found = metrics.find((m) => m.name === name);
  if (!found) throw new Error(`no metric "${name}" in ${metrics.map((m) => m.name).join(', ')}`);
  return found;
}

const counts = (m: Metric) => [m.hits, m.total, m.status];

function times<T>(n: number, make: (i: number) => T): T[] {
  return Array.from({ length: n }, (_, i) => make(i));
}

/** n cases answered right, then the rest answered by `wrong`. */
function cases(labels: TaggerLabel[], right: number, wrong: (l: TaggerLabel) => unknown) {
  return labels.map((l, i): TaggerCase => ({
    label: l,
    answer: i < right ? rightAnswer(l) : wrong(l),
  }));
}

const nonDeveloper = () =>
  label({
    input: posting(String(Math.random()), 'Senior Mobile Veterinarian'),
    role: { value: 'not_developer', evidence: 'Mobile Veterinarian' },
  });

describe('eval 1, role', () => {
  it('a tagger that matches every label passes overall', () => {
    const all = times(10, () => label());
    expect(counts(metric(scoreRole(cases(all, 10, () => null)), 'role: overall'))).toEqual([
      10,
      10,
      'PASS',
    ]);
  });

  it('overall passes at 90% right and fails at 80%', () => {
    const all = times(10, () => label());
    const wrongRole = (l: TaggerLabel) => ({
      ...rightAnswer(l),
      role: { value: 'frontend', evidence: 'Engineer' },
    });
    expect(metric(scoreRole(cases(all, 9, wrongRole)), 'role: overall').status).toBe('PASS');
    expect(metric(scoreRole(cases(all, 8, wrongRole)), 'role: overall').status).toBe('FAIL');
  });

  it('a missing answer (the tagger threw or returned nothing) is never counted as right', () => {
    const all = times(10, () => label());
    for (const empty of [undefined, null, {}, 'backend', { role: null }, { role: {} }]) {
      expect(counts(metric(scoreRole(cases(all, 0, () => empty)), 'role: overall'))).toEqual([
        0,
        10,
        'FAIL',
      ]);
    }
  });

  it('the right role with no quoted words is wrong (null, empty or blank evidence)', () => {
    const all = times(3, () => label());
    for (const evidence of [null, '', '   ', undefined, 42]) {
      const answers = cases(all, 0, (l) => ({
        ...rightAnswer(l),
        role: { value: 'backend', evidence },
      }));
      expect(metric(scoreRole(answers), 'role: overall').hits).toBe(0);
    }
  });

  it('quoted words that are not in the posting count as no evidence', () => {
    const all = times(3, () => label());
    const answers = cases(all, 0, (l) => ({
      ...rightAnswer(l),
      role: { value: 'backend', evidence: 'Backend Engineer (Rust)' },
    }));
    expect(metric(scoreRole(answers), 'role: overall').hits).toBe(0);
  });

  it('evidence is found whatever its case and spacing, in the title, location or description', () => {
    const all = times(3, () => label());
    const quotes = ['senior   BACKEND engineer', 'london, uk', 'with go and\npostgresql'];
    const answers = all.map((l, i): TaggerCase => ({
      label: l,
      answer: { ...rightAnswer(l), role: { value: 'backend', evidence: quotes[i] } },
    }));
    expect(metric(scoreRole(answers), 'role: overall').hits).toBe(3);
  });

  it('a posting with no location text still has its title and description searched', () => {
    const l = label({ input: { ...posting('nl'), locationText: null } });
    expect(metric(scoreRole([{ label: l, answer: rightAnswer(l) }]), 'role: overall').hits).toBe(1);
  });

  it('a not_stated label is matched only by a not_stated answer with no evidence', () => {
    const l = label({ role: NOT_STATED_TAG });
    const score = (role: unknown) =>
      metric(scoreRole([{ label: l, answer: { ...rightAnswer(l), role } }]), 'role: overall').hits;
    expect(score(NOT_STATED_TAG)).toBe(1);
    expect(score({ value: 'not_stated', evidence: 'Backend Engineer' })).toBe(0);
    expect(score({ value: 'not_stated' })).toBe(0);
    expect(score({ value: 'backend', evidence: 'Backend Engineer' })).toBe(0);
  });

  it('lists every one of the 14 categories and not_developer, each needing 80%', () => {
    const names = scoreRole([]).map((m) => m.name);
    for (const role of [...ROLES, 'not_developer']) expect(names).toContain(`role: ${role}`);
    const backend = times(5, () => label());
    const wrong = (l: TaggerLabel) => ({
      ...rightAnswer(l),
      role: { value: 'frontend', evidence: 'Backend' },
    });
    expect(metric(scoreRole(cases(backend, 4, wrong)), 'role: backend')).toMatchObject({
      hits: 4,
      total: 5,
      target: { op: '>=', percent: 80 },
      status: 'PASS',
    });
    expect(metric(scoreRole(cases(backend, 3, wrong)), 'role: backend').status).toBe('FAIL');
  });

  it('a category with fewer than 5 items is shown but not judged, and still counts overall', () => {
    const backend = times(4, () => label());
    const wrong = (l: TaggerLabel) => ({
      ...rightAnswer(l),
      role: { value: 'frontend', evidence: 'Backend' },
    });
    const metrics = scoreRole(cases(backend, 0, wrong));
    expect(counts(metric(metrics, 'role: backend'))).toEqual([0, 4, 'NOT JUDGED']);
    expect(counts(metric(metrics, 'role: overall'))).toEqual([0, 4, 'FAIL']);
  });

  it('a not_stated role label gets its own row only when the set has one', () => {
    expect(scoreRole([]).some((m) => m.name === 'role: not_stated')).toBe(false);
    const backend = label();
    const noRow = scoreRole([{ label: backend, answer: rightAnswer(backend) }]);
    expect(noRow.some((m) => m.name === 'role: not_stated')).toBe(false);
    const l = label({ role: NOT_STATED_TAG });
    const rows = scoreRole([{ label: l, answer: rightAnswer(l) }]);
    expect(counts(metric(rows, 'role: not_stated'))).toEqual([1, 1, 'NOT JUDGED']);
  });

  it('a non-developer posting tagged as a developer role counts as kept: 1 in 50 passes, 2 fail', () => {
    const vets = times(50, nonDeveloper);
    const tagged = (l: TaggerLabel) => ({
      ...rightAnswer(l),
      role: { value: 'mobile', evidence: 'Mobile' },
    });
    const kept = (right: number) =>
      metric(scoreRole(cases(vets, right, tagged)), 'role: non-developer kept');
    expect(kept(49)).toMatchObject({
      hits: 1,
      total: 50,
      target: { op: '<=', percent: 2 },
      status: 'PASS',
    });
    expect(kept(48).status).toBe('FAIL');
  });

  it('an empty answer on a non-developer posting counts as kept, so it cannot hide a leak', () => {
    const vets = times(10, nonDeveloper);
    expect(
      counts(metric(scoreRole(cases(vets, 0, () => ({}))), 'role: non-developer kept')),
    ).toEqual([10, 10, 'FAIL']);
  });

  it('non-developer kept with no non-developer items in the set fails as having nothing to score', () => {
    expect(counts(metric(scoreRole([]), 'role: non-developer kept'))).toEqual([0, 0, 'FAIL']);
  });
});

describe('eval 2, level, years, place and arrangement', () => {
  it('a tagger that matches every label passes all of them', () => {
    const all = [
      ...times(5, () => label()),
      ...times(5, () => label({ yearsMin: NOT_STATED_TAG })),
    ];
    const metrics = scoreLevelYearsPlace(cases(all, 10, () => null));
    expect(metrics.map((m) => [m.name, m.status])).toEqual([
      ['level', 'PASS'],
      ['level: senior or staff+ tagged entry', 'PASS'],
      ['years: exact when stated', 'PASS'],
      ['years: made up', 'PASS'],
      ['place (countries)', 'PASS'],
      ['arrangement', 'PASS'],
    ]);
  });

  it('level passes at 85% and fails below', () => {
    const all = times(20, () => label());
    const mid = (l: TaggerLabel) => ({
      ...rightAnswer(l),
      level: { value: 'mid', evidence: 'Senior' },
    });
    expect(metric(scoreLevelYearsPlace(cases(all, 17, mid)), 'level')).toMatchObject({
      hits: 17,
      target: { op: '>=', percent: 85 },
      status: 'PASS',
    });
    expect(metric(scoreLevelYearsPlace(cases(all, 16, mid)), 'level').status).toBe('FAIL');
  });

  it('a senior or staff+ job tagged entry counts against the 3% limit; a mid one does not', () => {
    const senior = [
      ...times(17, () => label()),
      ...times(17, () => label({ level: { value: 'staff_plus', evidence: 'Senior' } })),
    ];
    const entry = (l: TaggerLabel) => ({
      ...rightAnswer(l),
      level: { value: 'entry', evidence: 'Senior' },
    });
    const name = 'level: senior or staff+ tagged entry';
    expect(metric(scoreLevelYearsPlace(cases(senior, 33, entry)), name)).toMatchObject({
      hits: 1,
      total: 34,
      target: { op: '<=', percent: 3 },
      status: 'PASS',
    });
    expect(metric(scoreLevelYearsPlace(cases(senior, 32, entry)), name).status).toBe('FAIL');
    const mid = times(3, () => label({ level: { value: 'mid', evidence: 'Senior' } }));
    expect(metric(scoreLevelYearsPlace(cases(mid, 0, entry)), name).total).toBe(0);
  });

  it('a senior job given no level counts as tagged entry, the worst case', () => {
    const senior = times(5, () => label());
    const name = 'level: senior or staff+ tagged entry';
    for (const level of [undefined, { evidence: 'Senior' }, { value: null, evidence: 'Senior' }]) {
      const blank = (l: TaggerLabel) => ({ ...rightAnswer(l), level });
      expect(metric(scoreLevelYearsPlace(cases(senior, 0, blank)), name).hits).toBe(5);
    }
  });

  it('a stated level with no quoted words is wrong; a wrong not_stated label match is wrong', () => {
    const l = label();
    const level = (lv: unknown) =>
      metric(
        scoreLevelYearsPlace([{ label: l, answer: { ...rightAnswer(l), level: lv } }]),
        'level',
      ).hits;
    expect(level({ value: 'senior', evidence: null })).toBe(0);
    expect(level(NOT_STATED_TAG)).toBe(0);
    expect(level({ value: 'senior', evidence: 'Senior' })).toBe(1);
  });

  it('years must be exact when the posting states them: 9 of 10 passes, 8 fails', () => {
    const all = times(10, () => label());
    const off = (l: TaggerLabel) => ({
      ...rightAnswer(l),
      yearsMin: { value: 3, evidence: '5+ years' },
    });
    expect(
      metric(scoreLevelYearsPlace(cases(all, 9, off)), 'years: exact when stated'),
    ).toMatchObject({
      hits: 9,
      total: 10,
      target: { op: '>=', percent: 90 },
      status: 'PASS',
    });
    expect(
      metric(scoreLevelYearsPlace(cases(all, 8, off)), 'years: exact when stated').status,
    ).toBe('FAIL');
  });

  it('years given as text are not a number', () => {
    const l = label();
    const answer = { ...rightAnswer(l), yearsMin: { value: '5', evidence: '5+ years' } };
    expect(
      metric(scoreLevelYearsPlace([{ label: l, answer }]), 'years: exact when stated').hits,
    ).toBe(0);
  });

  it('a number where the posting states no years is made up: one is a FAIL', () => {
    const silent = times(10, () => label({ yearsMin: NOT_STATED_TAG }));
    const madeUp = (l: TaggerLabel) => ({
      ...rightAnswer(l),
      yearsMin: { value: 5, evidence: '5+ years' },
    });
    expect(metric(scoreLevelYearsPlace(cases(silent, 10, madeUp)), 'years: made up')).toMatchObject(
      {
        hits: 0,
        total: 10,
        target: { op: '<=', percent: 0 },
        status: 'PASS',
      },
    );
    expect(
      counts(metric(scoreLevelYearsPlace(cases(silent, 9, madeUp)), 'years: made up')),
    ).toEqual([1, 10, 'FAIL']);
  });

  it('a missing years answer, or not_stated with evidence, also counts as made up', () => {
    const silent = times(2, () => label({ yearsMin: NOT_STATED_TAG }));
    const answers: TaggerCase[] = [
      { label: silent[0]!, answer: { ...rightAnswer(silent[0]!), yearsMin: undefined } },
      {
        label: silent[1]!,
        answer: {
          ...rightAnswer(silent[1]!),
          yearsMin: { value: 'not_stated', evidence: '5+ years' },
        },
      },
    ];
    expect(metric(scoreLevelYearsPlace(answers), 'years: made up').hits).toBe(2);
  });

  it('years exact counts only stated labels, and made up only not_stated ones', () => {
    const all = [
      ...times(4, () => label()),
      ...times(6, () => label({ yearsMin: NOT_STATED_TAG })),
    ];
    const metrics = scoreLevelYearsPlace(cases(all, 10, () => null));
    expect(metric(metrics, 'years: exact when stated').total).toBe(4);
    expect(metric(metrics, 'years: made up').total).toBe(6);
  });

  it('countries are compared as a set: order and repeats do not matter, missing or extra ones do', () => {
    const l = label({ countries: { value: ['GB', 'IE'], evidence: 'London, UK' } });
    const place = (value: unknown) =>
      metric(
        scoreLevelYearsPlace([
          { label: l, answer: { ...rightAnswer(l), countries: { value, evidence: 'London, UK' } } },
        ]),
        'place (countries)',
      ).hits;
    expect(place(['IE', 'GB'])).toBe(1);
    expect(place(['GB', 'IE', 'GB'])).toBe(1);
    expect(place(['GB'])).toBe(0);
    expect(place(['GB', 'GB'])).toBe(0);
    expect(place(['GB', 'IE', 'FR'])).toBe(0);
    expect(place(['GB', 'FR'])).toBe(0);
    expect(place([])).toBe(0);
    expect(place(5)).toBe(0);
    expect(place('GB')).toBe(0);
  });

  it('place passes at 90% and fails below', () => {
    const all = times(10, () => label());
    const elsewhere = (l: TaggerLabel) => ({
      ...rightAnswer(l),
      countries: { value: ['US'], evidence: 'London' },
    });
    expect(
      metric(scoreLevelYearsPlace(cases(all, 9, elsewhere)), 'place (countries)'),
    ).toMatchObject({
      target: { op: '>=', percent: 90 },
      status: 'PASS',
    });
    expect(metric(scoreLevelYearsPlace(cases(all, 8, elsewhere)), 'place (countries)').status).toBe(
      'FAIL',
    );
  });

  it('arrangement passes at 90% and fails below; an empty answer is wrong', () => {
    const all = times(10, () => label());
    const onsite = (l: TaggerLabel) => ({
      ...rightAnswer(l),
      arrangement: { value: 'onsite', evidence: 'office' },
    });
    expect(metric(scoreLevelYearsPlace(cases(all, 9, onsite)), 'arrangement')).toMatchObject({
      target: { op: '>=', percent: 90 },
      status: 'PASS',
    });
    expect(metric(scoreLevelYearsPlace(cases(all, 8, onsite)), 'arrangement').status).toBe('FAIL');
    expect(metric(scoreLevelYearsPlace(cases(all, 0, () => ({}))), 'arrangement').hits).toBe(0);
  });

  it('every labelled posting is scored, non-developer ones too (the same set for every tagger eval)', () => {
    const metrics = scoreLevelYearsPlace(cases([label(), nonDeveloper()], 1, () => ({})));
    expect(counts(metric(metrics, 'level'))).toEqual([1, 2, 'FAIL']);
    expect(metric(metrics, 'level: senior or staff+ tagged entry').total).toBe(2);
    expect(metric(metrics, 'years: exact when stated').total).toBe(2);
    expect(metric(metrics, 'place (countries)').total).toBe(2);
    expect(metric(metrics, 'arrangement').total).toBe(2);
  });
});

describe('eval 3, skills (micro-averaged over canonical names)', () => {
  const go = { name: 'go', evidence: 'Go' };
  const kafka = { name: 'kafka', evidence: 'Kafka' };
  const one = () => label({ skills: [go] });

  it('precision and recall pass exactly at 95% and 85%', () => {
    // 19 found, 1 tagged that the label does not have (and its go missed): precision 19/20, recall 19/20.
    const all = times(20, one);
    const metrics = scoreSkills(cases(all, 19, (l) => ({ ...rightAnswer(l), skills: [kafka] })));
    expect(metric(metrics, 'skills: precision')).toMatchObject({
      hits: 19,
      total: 20,
      target: { op: '>=', percent: 95 },
      status: 'PASS',
    });
    expect(metric(metrics, 'skills: recall')).toMatchObject({
      hits: 19,
      total: 20,
      target: { op: '>=', percent: 85 },
      status: 'PASS',
    });
  });

  it('precision fails at 90%', () => {
    const all = times(20, one);
    const extra = (l: TaggerLabel) => ({ ...rightAnswer(l), skills: [go, kafka] });
    expect(counts(metric(scoreSkills(cases(all, 18, extra)), 'skills: precision'))).toEqual([
      20,
      22,
      'FAIL',
    ]);
  });

  it('recall passes at 85% and fails at 80%', () => {
    const all = times(20, one);
    const none = (l: TaggerLabel) => ({ ...rightAnswer(l), skills: [] });
    expect(metric(scoreSkills(cases(all, 17, none)), 'skills: recall').status).toBe('PASS');
    expect(counts(metric(scoreSkills(cases(all, 16, none)), 'skills: recall'))).toEqual([
      16,
      20,
      'FAIL',
    ]);
  });

  it('a tagger that names no skills has no precision to show: it fails, it is not 100%', () => {
    const all = times(5, one);
    for (const answer of [undefined, null, 'go']) {
      const metrics = scoreSkills(cases(all, 0, () => answer));
      expect(counts(metric(metrics, 'skills: recall'))).toEqual([0, 5, 'FAIL']);
    }
    for (const skills of [[], undefined, null, 'go']) {
      const metrics = scoreSkills(cases(all, 0, (l) => ({ ...rightAnswer(l), skills })));
      expect(counts(metric(metrics, 'skills: precision'))).toEqual([0, 0, 'FAIL']);
      expect(counts(metric(metrics, 'skills: recall'))).toEqual([0, 5, 'FAIL']);
    }
  });

  it('a skill with no quoted words, or words not in the posting, is a wrong tag and not a find', () => {
    const l = one();
    for (const bad of [
      { name: 'go', evidence: '' },
      { name: 'go', evidence: '  ' },
      { name: 'go' },
      { name: 'go', evidence: 'Golang' },
      { name: '', evidence: 'Go' },
      { name: '  ', evidence: 'Go' },
      { evidence: 'Go' },
      null,
      'go',
    ]) {
      const metrics = scoreSkills([{ label: l, answer: { ...rightAnswer(l), skills: [bad] } }]);
      expect([
        metric(metrics, 'skills: precision').hits,
        metric(metrics, 'skills: precision').total,
      ]).toEqual([0, 1]);
      expect(metric(metrics, 'skills: recall').hits).toBe(0);
    }
  });

  it('names match whatever their case and outer spaces; a repeat counts once', () => {
    const l = label({ skills: [go, { name: 'postgresql', evidence: 'PostgreSQL' }] });
    const skills = [
      { name: ' PostgreSQL ', evidence: 'PostgreSQL' },
      { name: 'go', evidence: 'Go' },
      { name: 'Go', evidence: 'go' },
    ];
    const metrics = scoreSkills([{ label: l, answer: { ...rightAnswer(l), skills } }]);
    expect(counts(metric(metrics, 'skills: precision'))).toEqual([2, 2, 'PASS']);
    expect(counts(metric(metrics, 'skills: recall'))).toEqual([2, 2, 'PASS']);
  });

  it('a label spelling and the registry name of one skill match ("spring boot" is the registry\'s spring)', () => {
    // Real tune posting (Capco): the labeller wrote "spring boot" and "rest api"; the registry lists
    // them as aliases of spring and rest, the only names a tagger can answer with.
    const l = tuneLabel('greenhouse:capco:8268408');
    const skills = [
      { name: 'spring', evidence: 'Java and Spring Boot' },
      { name: 'rest', evidence: 'Develop REST APIs' },
    ];
    const metrics = scoreSkills([
      {
        label: {
          ...l,
          skills: l.skills.filter((s) => ['spring boot', 'rest api'].includes(s.name)),
        },
        answer: { ...rightAnswer(l), skills },
      },
    ]);
    expect(counts(metric(metrics, 'skills: precision'))).toEqual([2, 2, 'PASS']);
    expect(counts(metric(metrics, 'skills: recall'))).toEqual([2, 2, 'PASS']);
  });

  it('non-developer postings count in the skill numbers too', () => {
    const metrics = scoreSkills(cases([one(), nonDeveloper()], 1, () => ({})));
    expect(counts(metric(metrics, 'skills: recall'))).toEqual([1, 3, 'FAIL']);
  });

  /** A posting that also names a skill the registry has no entry or alias for. */
  const withUnknown = (...unknown: string[]) =>
    label({
      input: {
        ...posting(String(Math.random())),
        descriptionText: `${DESCRIPTION} You will also run ${unknown.join(' and ')}.`,
      },
      skills: [go, ...unknown.map((name) => ({ name: name.toLowerCase(), evidence: name }))],
    });

  it('recall counts only labelled skills the registry knows: a tagger cannot find the others', () => {
    const l = withUnknown('Active Directory');
    const metrics = scoreSkills([{ label: l, answer: rightAnswer(l) }]);
    expect(counts(metric(metrics, 'skills: precision'))).toEqual([2, 2, 'PASS']);
    expect(counts(metric(metrics, 'skills: recall'))).toEqual([1, 1, 'PASS']);
  });

  it('finding a skill the registry lacks adds nothing to recall; a missed registry skill still counts against it', () => {
    const l = withUnknown('Active Directory');
    const answer = {
      ...rightAnswer(l),
      skills: [{ name: 'active directory', evidence: 'Active Directory' }],
    };
    expect(counts(metric(scoreSkills([{ label: l, answer }]), 'skills: recall'))).toEqual([
      0,
      1,
      'FAIL',
    ]);
  });

  it('registry coverage is labelled skills the registry knows over all labelled skills, with no target', () => {
    const all = [withUnknown('Active Directory', 'Burp Suite'), one()];
    const coverage = metric(scoreSkills(cases(all, 2, () => null)), 'skills: registry coverage');
    expect(coverage).toMatchObject({ hits: 2, total: 4, target: null, status: 'REPORTED' });
  });

  it('registry coverage never fails the eval, even when the registry knows none of the labels', () => {
    const l = label({
      input: { ...posting('ad'), descriptionText: 'We run Active Directory.' },
      skills: [{ name: 'active directory', evidence: 'Active Directory' }],
    });
    for (const labels of [[l], []]) {
      const coverage = metric(
        scoreSkills(cases(labels, 1, () => null)),
        'skills: registry coverage',
      );
      expect(coverage.status).toBe('REPORTED');
      expect(failed([coverage])).toBe(false);
    }
  });

  it('registry coverage reads a label through its alias ("spring boot" is the registry\'s spring)', () => {
    const l = tuneLabel('greenhouse:capco:8268408');
    const only = {
      ...l,
      skills: l.skills.filter((s) => ['spring boot', 'rest api'].includes(s.name)),
    };
    const coverage = metric(
      scoreSkills([{ label: only, answer: null }]),
      'skills: registry coverage',
    );
    expect([coverage.hits, coverage.total]).toEqual([2, 2]);
  });
});

describe('scoreTagger', () => {
  it('returns eval 1, 2 and 3 in that order', () => {
    const names = scoreTagger([]).map((m) => m.name);
    expect(names[0]).toBe('role: overall');
    expect(names.indexOf('level')).toBeGreaterThan(names.indexOf('role: non-developer kept'));
    expect(names.slice(-3)).toEqual([
      'skills: precision',
      'skills: recall',
      'skills: registry coverage',
    ]);
  });

  it('an empty answer for every posting fails every judged target', () => {
    const all = [
      ...times(5, () => label()),
      ...times(5, () => label({ yearsMin: NOT_STATED_TAG })),
      ...times(5, nonDeveloper),
    ];
    const judged = scoreTagger(cases(all, 0, () => ({}))).filter((m) => m.status !== 'NOT JUDGED');
    expect(judged.length).toBeGreaterThan(0);
    expect(judged.filter((m) => m.status === 'PASS').map((m) => m.name)).toEqual([]);
  });
});

/** The committed tune labels: real postings, each with the tags a person read in it. */
const TUNE = TaggerLabelFile.parse(JSON.parse(readRepoFile('evals/tagger/tune.json')));

function tuneLabel(id: string): TaggerLabel {
  const found = TUNE.find((l) => l.id === id);
  if (!found) throw new Error(`no tune label ${id}`);
  return found;
}

/** Every tag of a label that the label's own answer does not get right, as "<id> <tag>". */
function refusedTags(l: TaggerLabel): string[] {
  const refused: string[] = [];
  const one = (answer: unknown): TaggerCase[] => [{ label: l, answer }];
  const own = one(rightAnswer(l));
  if (metric(scoreRole(own), 'role: overall').hits !== 1) refused.push(`${l.id} role`);
  const place = scoreLevelYearsPlace(own);
  if (metric(place, 'level').hits !== 1) refused.push(`${l.id} level`);
  const yearsRight =
    l.yearsMin.value === 'not_stated'
      ? metric(place, 'years: made up').hits === 0
      : metric(place, 'years: exact when stated').hits === 1;
  if (!yearsRight) refused.push(`${l.id} yearsMin`);
  if (metric(place, 'arrangement').hits !== 1) refused.push(`${l.id} arrangement`);
  if (metric(place, 'place (countries)').hits !== 1) refused.push(`${l.id} countries`);
  for (const skill of l.skills) {
    const skills = scoreSkills(one({ ...rightAnswer(l), skills: [skill] }));
    if (metric(skills, 'skills: precision').hits !== 1) refused.push(`${l.id} skill ${skill.name}`);
  }
  return refused;
}

const PART = 'partial name, no alias in the skill registry';
const SYNONYM = 'other words for the skill, no alias in the skill registry';
const LANGUAGE = 'the skill in another language';
const TYPO = 'the posting misspells it';
const MONTHS = 'years given in months, and years evidence must name the number';
const LEVEL_WORD = 'a level word the quote check does not know';

/**
 * Tune labels whose evidence the scorer refuses, each with why. None of them is a general rule the
 * scorer could loosen without letting wrong tags through: "Compose" or "CAN" as kubernetes-style
 * aliases would back any sentence with that word. A tagger that answers exactly like the labeller
 * gets these tags marked wrong: a skill in precision (and in recall when the registry knows its name;
 * the others show up in registry coverage instead), years and level in their own numbers. Fix by
 * adding aliases to the registry or by relabelling, then delete the line here.
 */
const REFUSED_TUNE_TAGS: Record<string, string> = {
  'greenhouse:atwellgroup:5277269007 skill microsoft office': `${PART}: "MS office"`,
  'greenhouse:eosfitness:4038627009 skill microsoft office': `${PART}: "MS Office"`,
  'ashby:bereal:f760844b-606e-4da5-ba9a-49e532be27b8 skill jetpack compose': `${PART}: "Compose"`,
  'ashby:thought-machine:ab2745ac-35d2-4639-a957-fefbb2b17867 skill burp suite': `${PART}: "Burp proxy"`,
  'greenhouse:smxtech:7975124003 skill sap hana': `${PART}: "HANA"`,
  'lever:ispace-inc:fde8f6cb-5f4e-4f97-8ac2-f0ae9791a0cc skill rtos': `${SYNONYM}: "realtime OS"`,
  'lever:CYE:eee7d9cb-13be-4faf-8ee1-50ba3837cd79 skill microsoft 365': `${SYNONYM}: "Office365"`,
  'lever:CYE:eee7d9cb-13be-4faf-8ee1-50ba3837cd79 skill active directory': `${SYNONYM}: "Microsoft AD"`,
  'workable:commonai:70A063D053 skill llm': `${SYNONYM}: "large language model" (the alias is plural only)`,
  'ashby:Skydropx:8c01a3d3-90b7-46f2-a846-a860d9cf3a66 skill microservices': `${LANGUAGE}: "microservicios"`,
  'ashby:Skydropx:8c01a3d3-90b7-46f2-a846-a860d9cf3a66 skill windows server': `${LANGUAGE}: "servidores Windows"`,
  'ashby:thought-machine:ab2745ac-35d2-4639-a957-fefbb2b17867 skill kubernetes': `${TYPO}: "Kuberbetes"`,
  'greenhouse:pdtpartners:5403145 skill python': `${TYPO}: "p ython"`,
  'ashby:sardine:608df249-9777-4149-8fd2-5e3130c760a4 skill android ndk': `${PART}: "NDK"`,
  'greenhouse:microblink:5280049007 skill kotlin flows': `${PART}: "Flows"`,
  'lever:zoyi:3d2ea22d-be02-4c26-a491-2d4c9db531d1 skill aws config': `${PART}: "Config"`,
  'ashby:kandou-ai:eb8ed0af-0d99-4131-9c27-1393a4bbf6da skill ci/cd': `${PART}: "CI"`,
  'greenhouse:machindustries:4387877009 skill ci/cd': `${PART}: "CI-based validation"`,
  'ashby:Molg:bf03c0e2-b2f5-4e75-b822-e9a75d4eb2f5 skill python': `${SYNONYM}: "Python3"`,
  'ashby:egym:0a97ad45-3e80-45e5-9b87-75786b5aa820 skill pub/sub': `${SYNONYM}: "Google PubSub"`,
  'greenhouse:anthropic:5438030008 skill llm': `${SYNONYM}: "large language model" (the alias is plural only)`,
  'lever:unitq:4af63d78-028b-41e0-957f-040db10603ab skill ci/cd': `${SYNONYM}: "continuous build, integration, and deployment"`,
  'lever:zoyi:3d2ea22d-be02-4c26-a491-2d4c9db531d1 skill microservices': `${LANGUAGE}: "마이크로서비스"`,
  'greenhouse:truckstop:5284941007 skill aws lambda': `${TYPO}: "AWS Lamba"`,
  'greenhouse:truckstop:5284941007 skill rabbitmq': `${TYPO}: "Rabbit MQ"`,
  'workable:centrapay:99E31D4406 skill github': `${TYPO}: "Git hub"`,
  'greenhouse:avride:4516788009 yearsMin': `${MONTHS}: "36 months"`,
  'lever:coinspaid:8e8376f2-13e1-432b-8733-c75519ecebfb level': `${LEVEL_WORD}: "Middle"`,
};

describe('the tune labels themselves', () => {
  it('a tagger that answers exactly like the labeller gets every tag right (bar the listed gaps)', () => {
    expect(TUNE.length).toBeGreaterThan(200);
    expect(TUNE.flatMap(refusedTags).sort()).toEqual(Object.keys(REFUSED_TUNE_TAGS).sort());
    // Reads every label: over the usual 5 s on a busy computer.
  }, 30_000);
});

describe('evidence is whole words from the posting', () => {
  // "Senior Backend Developer", 5+ years, Docker and Kubernetes, in Istanbul.
  const roofstacks = () => tuneLabel('lever:roofstacks:3b558b4c-4521-4283-9543-ee8ba9220c41');
  const roleHits = (l: TaggerLabel, evidence: string) =>
    metric(
      scoreRole([
        { label: l, answer: { ...rightAnswer(l), role: { value: l.role.value, evidence } } },
      ]),
      'role: overall',
    ).hits;

  it('evidence that starts or ends inside a word of the posting is not a quote', () => {
    const l = roofstacks();
    expect(roleHits(l, 'Senior Backend Developer')).toBe(1);
    expect(roleHits(l, 'ackend Developer')).toBe(0);
    expect(roleHits(l, 'Senior Backend Develop')).toBe(0);
  });

  it('a level of "enior" is not quoted from "Senior"', () => {
    const l = roofstacks();
    const answer = { ...rightAnswer(l), level: { value: 'senior', evidence: 'enior' } };
    expect(metric(scoreLevelYearsPlace([{ label: l, answer }]), 'level').hits).toBe(0);
  });

  it('an accented letter is part of the word: "veloppeur" is not quoted from "Développeur"', () => {
    // Title "Développeur(se) logiciel IA | AI Software Developer".
    const l = tuneLabel('workable:valsoft-corp:EE42775BE3');
    expect(roleHits(l, 'Développeur(se) logiciel')).toBe(1);
    expect(roleHits(l, 'veloppeur(se) logiciel')).toBe(0);
  });

  it('evidence is at least 2 characters with a letter or digit: "a" or ".)," is not a quote', () => {
    // Both are whole words of the posting: "a global actor", "(Kafka, RabbitMQ, etc.),".
    const l = roofstacks();
    expect(roleHits(l, 'a')).toBe(0);
    expect(roleHits(l, ' .), ')).toBe(0);
    expect(roleHits(l, 'a global actor')).toBe(1);
  });

  it('a Latin word followed by a Korean particle is still a whole word ("Linux와 RTOS와")', () => {
    // Korean and Japanese attach particles with no space, so a change of script ends a word.
    const l = tuneLabel('ashby:42dot:1cfd36d5-26ce-4928-be2a-712c125d6d71');
    const linux = { name: 'linux', evidence: 'Linux와 RTOS' };
    const skills = scoreSkills([{ label: l, answer: { ...rightAnswer(l), skills: [linux] } }]);
    expect(metric(skills, 'skills: precision').hits).toBe(1);
  });
});

describe('evidence backs the value it is given for', () => {
  const roofstacks = () => tuneLabel('lever:roofstacks:3b558b4c-4521-4283-9543-ee8ba9220c41');
  const yearsHits = (l: TaggerLabel, evidence: string) =>
    metric(
      scoreLevelYearsPlace([
        {
          label: l,
          answer: { ...rightAnswer(l), yearsMin: { value: l.yearsMin.value, evidence } },
        },
      ]),
      'years: exact when stated',
    ).hits;

  const levelHits = (l: TaggerLabel, evidence: string) =>
    metric(
      scoreLevelYearsPlace([
        { label: l, answer: { ...rightAnswer(l), level: { value: l.level.value, evidence } } },
      ]),
      'level',
    ).hits;

  it('level: the evidence has a level word or a years figure, so "Backend Developer" backs nothing', () => {
    const l = roofstacks(); // "Senior Backend Developer"
    expect(levelHits(l, 'Senior Backend Developer')).toBe(1);
    expect(levelHits(l, 'Minimum 5+ years of experience in backend development')).toBe(1);
    expect(levelHits(l, 'Backend Developer')).toBe(0);
    expect(levelHits(l, 'carrying out innovative projects since 2015')).toBe(0);
  });

  it('level: a level word takes no plural, so "vs" is not the numeral V', () => {
    // "(win rate, expected vs realized margin)"; a plural would also read "Engineer is" as Engineer I.
    const l = tuneLabel('greenhouse:fanduel:8325675');
    expect(levelHits(l, 'expected vs realized margin')).toBe(0);
  });

  it('level: other forms of a level word count ("SVP" for VP, "Internship" for intern)', () => {
    expect(levelHits(tuneLabel('greenhouse:axs:8524201002'), 'SVP')).toBe(1);
    const cirrus = tuneLabel('lever:cirrus:db51b041-8f20-48e0-af08-be71201a8175');
    expect(levelHits(cirrus, 'Internship')).toBe(1);
  });

  const skillHits = (l: TaggerLabel, skill: { name: string; evidence: string }) =>
    metric(
      scoreSkills([{ label: l, answer: { ...rightAnswer(l), skills: [skill] } }]),
      'skills: precision',
    ).hits;

  it('skills: the evidence names the skill, so "the" or "Docker" does not back kubernetes', () => {
    const l = roofstacks(); // "containerization (Docker, Kubernetes)"
    expect(skillHits(l, { name: 'kubernetes', evidence: 'Docker, Kubernetes' })).toBe(1);
    expect(skillHits(l, { name: 'kubernetes', evidence: 'the' })).toBe(0);
    expect(skillHits(l, { name: 'kubernetes', evidence: 'Docker' })).toBe(0);
  });

  it('skills: a registry alias names the skill, whatever its case ("k8s" for kubernetes)', () => {
    const l = tuneLabel('lever:zeta:803792f5-0e9c-45bc-82ce-c0a552ce0cf8');
    expect(skillHits(l, { name: 'kubernetes', evidence: 'operating with k8s' })).toBe(1);
    expect(skillHits(l, { name: 'kubernetes', evidence: 'operating with' })).toBe(0);
  });

  it('skills: a skill the registry lacks must be named itself ("JWT")', () => {
    const l = roofstacks(); // "OAuth2, OpenID Connect, JWT"
    expect(skillHits(l, { name: 'jwt', evidence: 'OAuth2, OpenID Connect, JWT' })).toBe(1);
    expect(skillHits(l, { name: 'jwt', evidence: 'OAuth2, OpenID Connect' })).toBe(0);
  });

  it('role, arrangement and countries need only a quote: their words vary too much for a list', () => {
    const l = roofstacks();
    const answer = {
      ...rightAnswer(l),
      role: { value: 'backend', evidence: 'Developer' },
      countries: { value: ['TR'], evidence: 'Ataşehir/İstanbul' },
    };
    expect(metric(scoreRole([{ label: l, answer }]), 'role: overall').hits).toBe(1);
    const place = scoreLevelYearsPlace([{ label: l, answer }]);
    expect(metric(place, 'place (countries)').hits).toBe(1);
  });

  it('years: the evidence names the number, so "years of experience" alone does not back 5', () => {
    const l = roofstacks(); // "Minimum 5+ years of experience in backend development"
    expect(yearsHits(l, 'Minimum 5+ years of experience in backend development')).toBe(1);
    expect(yearsHits(l, 'years of experience in backend development')).toBe(0);
  });

  it('years: a 5 inside a longer number ("since 2015") is not 5', () => {
    expect(yearsHits(roofstacks(), 'carrying out innovative projects since 2015')).toBe(0);
  });

  it('years: the number may be a word ("Minimum five years")', () => {
    const l = tuneLabel('lever:dijital-team-pty-ltd:0ad45c63-5ecf-4e86-bf9b-2c99937997c5');
    expect(yearsHits(l, 'Minimum five years of relevant experience')).toBe(1);
    expect(yearsHits(l, 'years of relevant experience')).toBe(0);
  });

  it('years: 0 is backed by a figure in months (LABELLING decision 6), not by any sentence', () => {
    const l = tuneLabel('greenhouse:xai:5252108007'); // "3+ months of software programming ..."
    expect(yearsHits(l, '3+ months of software programming or development experience')).toBe(1);
    expect(yearsHits(l, 'onsite for a minimum of 12 consecutive weeks')).toBe(0);
  });
});
