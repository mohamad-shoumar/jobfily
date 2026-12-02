import { describe, expect, it } from 'vitest';
import { tagArrangement } from './arrangement.js';
import type { TaggerInput } from './types.js';

/**
 * Wall-clock guards hold in unit runs and CI. Under Stryker every statement is instrumented (a
 * 4,000-character location took 192 ms), so they step aside there; behaviour tests still run.
 */
const timed = it.skipIf(process.env.STRYKER_MUTATOR_WORKER !== undefined);

// Locations and description lines are trimmed from real postings: evals/tagger/tune.json inputs
// (item number in the test name) or the 2026-11-28 Ashby bulk crawl where it says so.
const posting = (locationText: string | null, descriptionText = '', title = 'Engineer') =>
  ({ title, locationText, descriptionText }) satisfies TaggerInput;

/** Fastest of three runs, in ms: backtracking is slow every time, a garbage-collection pause once. */
function fastest(run: () => void): number {
  let best = Infinity;
  for (let i = 0; i < 3; i++) {
    const started = performance.now();
    run();
    best = Math.min(best, performance.now() - started);
  }
  return best;
}
const tag = (locationText: string | null, descriptionText = '') =>
  tagArrangement(posting(locationText, descriptionText));

describe('tagArrangement: what the location says', () => {
  it('gives not_stated for a bare city with no other words, never onsite (tune 13)', () => {
    expect(tag('Berlin, Germany')).toEqual({ value: 'not_stated', evidence: null });
    expect(tag(null)).toEqual({ value: 'not_stated', evidence: null });
  });

  it('reads remote and hybrid words in the location', () => {
    expect(tag('Remote US')).toEqual({ value: 'remote', evidence: 'Remote' });
    expect(tag('Sofia, Bulgaria - Hybrid')).toEqual({ value: 'hybrid', evidence: 'Hybrid' });
    expect(tag('Home based - Worldwide')).toEqual({ value: 'remote', evidence: 'Home based' });
  });

  it('reads an "anywhere" location as remote', () => {
    expect(tag('Worldwide')).toEqual({ value: 'remote', evidence: 'Worldwide' });
  });

  it('reads remote offered next to an office as remote ("Remote - US / Boston, MA", tune 57)', () => {
    expect(tag('Remote - US / Boston, MA / New York, NY').value).toBe('remote');
    expect(tag('Greater Boston (Woburn, MA) – On-site/Hybrid').value).toBe('hybrid');
  });

  it('lets the location beat the description (tune 80: "This is a hybrid role" means mixed skills)', () => {
    const description =
      'This is a hybrid role — deeper SQL and DBT expertise than a traditional Data Health Program.';
    expect(tag('Remote (USA)', description)).toEqual({ value: 'remote', evidence: 'Remote' });
  });

  it('reads an explicit on-site word in the location', () => {
    expect(tag('Greater Boston (Woburn, MA) – On-site')).toEqual({
      value: 'onsite',
      evidence: 'On-site',
    });
  });

  it('reads "X Office" as onsite only when the description says nothing (tune 71, 50)', () => {
    expect(tag('Tel Aviv Office')).toEqual({ value: 'onsite', evidence: 'Office' });
    const hybrid =
      'The role is based in our London office on a hybrid basis, with 3 days per week in the office.';
    expect(tag('London Office', hybrid).value).toBe('hybrid');
  });
});

describe('tagArrangement: plain statements in the description', () => {
  it.each([
    ['#LI-Hybrid', 'hybrid', '#LI-Hybrid'],
    ['#LI - Hybrid', 'hybrid', '#LI - Hybrid'],
    ['#LI-remote', 'remote', '#LI-remote'],
    ['#LI-ML1 #LI-ONSITE', 'onsite', '#LI-ONSITE'],
    [
      'This hybrid role requires a regular presence in Colorado Springs, CO.',
      'hybrid',
      'hybrid role',
    ],
    ['This is a hybrid role in Los Angeles', 'hybrid', 'is a hybrid'],
    ['This role is hybrid based in Pittsburgh, PA.', 'hybrid', 'role is hybrid'],
    ['Location: Montreal, hybrid possible. Junior and senior levels.', 'hybrid', 'hybrid possible'],
    ['Work Model: Hybrid, 3 days per week in office', 'hybrid', 'Hybrid'],
    ['Job Type – Hybrid', 'hybrid', 'Hybrid'],
    ['Engineering | Platform Engineering | Hybrid (US)', 'hybrid', 'Hybrid'],
    ['This is a remote role . We hire globally', 'remote', 'This is a remote'],
    ['This role is remote, based out of the United States or Canada.', 'remote', 'role is remote'],
    ['- Working setup: this is a 100% remote role', 'remote', 'this is a 100% remote'],
    ['- Esquema: 100% remoto.', 'remote', '100% remoto'],
    ['Location: Canada (remote)', 'remote', 'remote'],
    [
      'This position may be performed remotely within the United States.',
      'remote',
      'position may be performed remotely',
    ],
    ['- This role requires you to be onsite.', 'onsite', 'role requires you to be onsite'],
    ['This role is 100% onsite in Cincinnati, OH.', 'onsite', 'role is 100% onsite'],
    ['This is not a remote position.', 'onsite', 'not a remote position'],
    ['Location: Montreal (on-site)', 'onsite', 'on-site'],
    ['Engineering · Full-time · On-site, San Francisco · Salary: $180K', 'onsite', 'On-site'],
    ['Full-time, onsite in San Francisco.', 'onsite', 'Full-time, onsite'],
  ])('reads %j as %s', (line, value, evidence) => {
    expect(tag('San Francisco', line)).toEqual({ value, evidence });
  });

  it.each([
    ['Hybrid, with Cambridge attendance agreed individually around collaboration', 'Hybrid'],
    ['Location: London - hybrid (Wednesday & Thursday office days)', 'hybrid'],
    [
      'This role is based out of our Amsterdam office. We are an office-first company and value in-person collaboration (hybrid); we do not offer remote-only roles.',
      'hybrid',
    ],
  ])(
    'reads a hybrid label at the start of a line, after a dash or in brackets: %j',
    (line, evidence) => {
      expect(tag('Amsterdam', line)).toEqual({ value: 'hybrid', evidence });
    },
  );

  it('reads a title that says remote', () => {
    expect(tagArrangement(posting('Toronto', '', 'Senior Backend Engineer (Remote)'))).toEqual({
      value: 'remote',
      evidence: 'Remote',
    });
  });
});

describe('tagArrangement: days in the office', () => {
  it.each([
    ['Four days per week in our Flatiron office, with one remote day', 'hybrid'],
    ["You'll work from our London office three days a week.", 'hybrid'],
    ['Working from our CI&T office in Campinas 3x a week is mandatory.', 'hybrid'],
    ['- Willingness to work in person at our office 4-5 days a week', 'hybrid'],
    ['- Work 3 days in the office and 2 days from home', 'hybrid'],
    ['- Flexible Working: 3 remote days per week and 4 fully remote weeks per year.', 'hybrid'],
    [
      '- Logistics: On-site visits to clients’ facilities and our office in NYC (Soho) 2/week.',
      'hybrid',
    ],
    ['Cirrus Logic follows a 2+ day in-office work schedule', 'hybrid'],
    ['Télétravail : 2 à 3 jours par semaine,', 'hybrid'],
    ['We work in person five days a week in San Francisco, New York, and London.', 'onsite'],
    ['• Requires 5 days/week in-office collaboration with the teams.', 'onsite'],
  ])('reads %j as %s', (line, value) => {
    expect(tag('San Francisco', line).value).toBe(value);
  });

  it("reads a required presence at the employer's site five days a week as onsite", () => {
    // Trimmed from an Ashby posting in the bulk crawl (location "Dallas, TX - Data Center").
    const line =
      '*Note: This position requires presence in our Plano, TX Data Center 5 days per week';
    expect(tag('Dallas, TX - Data Center', line)).toEqual({
      value: 'onsite',
      evidence: '5 days per week',
    });
  });

  it('counts days only next to an office word ("1x per" a month is not a week in the office)', () => {
    // Trimmed from an Ashby posting (bulk crawl): a monthly team meeting, no office days.
    expect(tag('Toronto', 'We meet as a team 1x per month to plan the roadmap.').value).toBe(
      'not_stated',
    );
  });
});

describe('tagArrangement: choosing between statements', () => {
  it('reads remote offered as a choice as remote (decision 10)', () => {
    expect(
      tag(
        'Toronto, Canada',
        '- Flexibility — Work where you thrive, with remote and hybrid options available across most regions',
      ),
    ).toEqual({ value: 'remote', evidence: 'remote and hybrid' });
    expect(
      tag('Brno', '- Hybrid work in Prague (Karlin), Brno (Clubco) or remote in CZ/SK.').value,
    ).toBe('remote');
    expect(
      tag('Sri Lanka', '🌍 Flexible work – home or office, wherever you do your best work').value,
    ).toBe('remote');
  });

  it('does not read "office and remote" in a hybrid line as a remote choice (tune 9)', () => {
    const lines =
      '- Hybrid Workplace: We work in a hybrid model, balancing office and remote work\n#LI-Hybrid';
    expect(tag('Helsinki, Uusimaa, Finland', lines).value).toBe('hybrid');
  });

  it('ignores remote and hybrid that the sentence turns down (tune 23)', () => {
    const lines =
      '- This role requires you to be onsite. Remote and/or hybrid work will not be considered';
    expect(tag('Hawthorne, CA', lines).value).toBe('onsite');
  });

  it('does not read "no commuting" as turning down the remote before it (tune 6)', () => {
    expect(tag('Europe', '- Fully remote - no commuting, no office constraints.').value).toBe(
      'remote',
    );
  });

  it('prefers hybrid to onsite when a posting says both (tune 14)', () => {
    const line =
      '- Work in a product-focused, agile environment onsite in our Somerville, MA office (Optional Hybrid Schedule: 3 days onsite / 2 days remote)';
    expect(tag('Boston, MA', line).value).toBe('hybrid');
  });

  it('lets a plain onsite statement beat a hybrid culture line (Greenhouse, anthropic)', () => {
    // Trimmed from the bulk crawl: a research role at a company with a hybrid policy elsewhere.
    const lines =
      'This role is fully on-site in the San Francisco Bay Area.\nLocation-based hybrid policy:';
    expect(tag('San Francisco, CA', lines)).toEqual({
      value: 'onsite',
      evidence: 'role is fully on-site',
    });
  });

  it('reads remote offered as a choice over a hybrid tag in the same posting (Ashby, gooddata)', () => {
    const lines =
      ' to join our team. Working remote or hybrid is a possibility, and we also have the option to work onsite from our Brno or Prague offices.\n#LI-Hybrid';
    expect(tag('Prague', lines)).toEqual({ value: 'remote', evidence: 'remote or hybrid' });
  });

  it('lets a plain statement beat a culture line (tune 11, 25)', () => {
    expect(
      tag(
        'Reston,Virginia,United States',
        'This position is based in our Reston, VA office and offers a hybrid work schedule.',
      ).value,
    ).toBe('hybrid');
    expect(
      tag(
        'McLean, Virginia',
        'IDMe is a full-time, in-office culture.\nThis position will be based full-time in either our McLean, VA or Mountain View, CA office.',
      ).value,
    ).toBe('onsite');
  });

  it("reads being physically located in the employer's facility as onsite (tune 105)", () => {
    expect(
      tag('London, United Kingdom', 'Ability to be physically located in our facility').value,
    ).toBe('onsite');
  });

  it('reads a culture line when nothing plainer is said', () => {
    expect(
      tag('Tokyo', 'candidates who are based in Tokyo for our hybrid working model.').value,
    ).toBe('hybrid');
    expect(
      tag('Ann Arbor, MI', 'We operate as a distributed, remote first team, ensuring everyone')
        .value,
    ).toBe('remote');
    expect(
      tag(
        'Houston, Texas',
        'The Applications Engineer position will be based out of Zeeco’s Tulsa office or Zeeco’s Houston office.',
      ).value,
    ).toBe('onsite');
  });

  it('reads "in-office" as onsite only when it is about where the work is done', () => {
    // Both trimmed from Ashby postings in the bulk crawl.
    expect(tag('Emeryville', 'Full-time, in-office in Emeryville, California.').value).toBe(
      'onsite',
    );
    expect(tag('New York', '- Complimentary lunch and snacks for in-office employees').value).toBe(
      'not_stated',
    );
  });
});

describe('tagArrangement: words that are not about where the job is', () => {
  it.each([
    'It is purpose-built for on-premises data centers, private clouds, and hybrid environments.',
    'etrieval-augmented generation (RAG), embeddings, vector databases, or hybrid search.',
    '- Free on-site parking & pre-tax commuter benefits',
    'A half-day of on-sites (cultural fit & deep-dive technical interviews).',
    '- You are happy to travel and work onsite with customers',
    'Build and administer remote monitoring and management environments',
    '- Remote work flexibility.',
    '- Thoughtful Hybrid Workplace Set-up Benefits',
    '- Meals and snacks in the office',
  ])('gives not_stated for %j', (line) => {
    expect(tag('San Francisco', line)).toEqual({ value: 'not_stated', evidence: null });
  });
});

describe('tagArrangement: lines from Greenhouse and Lever that are not a remote choice or a label', () => {
  // Trimmed from the 2026-11-28 bulk crawl (a 3,000-posting sample read rule by rule).
  it('reads a hybrid schedule written "in-person/remote" as hybrid, not a remote choice', () => {
    const line =
      'Folia follows a hybrid in-person/remote schedule, with the team primarily working in-office on Tuesdays';
    expect(tag('Boston, MA', line).value).toBe('hybrid');
  });

  it('does not read home-or-office weekdays as remote offered', () => {
    const line =
      'Employees are on-site Tuesdays, Wednesdays, and Thursdays. Mondays and Fridays remain flexible work-from-home or office workdays.';
    // The label is hybrid by weekday names, which no rule reads yet; it must not be remote.
    expect(tag('Cambridge, MA', line).value).not.toBe('remote');
  });

  it.each([
    '- Visit patients in their home or office, drive to and from appointments, drop samples off at patient',
    'Scorpion supports a range of work arrangements, including in-office, hybrid, and remote roles.',
    '- Technical Interviews (If possible, on-site) (Duration: 60 minutes);',
    '- Physically located in Eastern or Central time zones (preferable)',
  ])('gives not_stated for %j', (line) => {
    expect(tag('Chicago, IL', line)).toEqual({ value: 'not_stated', evidence: null });
  });
});

describe('tagArrangement: quoting and size', () => {
  it('quotes words found in the posting', () => {
    const description =
      'Location: London - hybrid (Wednesday & Thursday office days)\n- We offer hybrid working';
    const result = tag('London, UK', description);
    expect(result.value).toBe('hybrid');
    expect(description).toContain(result.evidence);
  });

  timed('tags a 200 KB description in under 100 ms (no regex backtracking)', () => {
    const units = ['remote ', '3 days ', 'based in ', 'hybrid and ', 'office or ', ' ', 'not '];
    units.push('\n', 'a\n', 'remote\n');
    for (const unit of units) {
      const descriptionText = unit.repeat(Math.ceil(200_000 / unit.length));
      const ms = fastest(() => tagArrangement(posting('London', descriptionText)));
      expect(ms, JSON.stringify(unit)).toBeLessThan(100);
    }
  });
});
