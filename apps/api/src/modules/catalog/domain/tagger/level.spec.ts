import { describe, expect, it } from 'vitest';
import type { Level, Tagged } from '../taxonomy.js';
import { tagLevel } from './level.js';
import type { TaggerInput } from './types.js';

// Titles and description lines are real: tune.json items (id in the comment) or, for table words no
// tune item has, titles from the 2026-11-28 bulk fetch. The table words "medior"
// (alone), "sênior" and "distinguished" have no real title in either, so they have no test here.
const posting = (title: string, descriptionText = ''): TaggerInput => ({
  title,
  locationText: null,
  descriptionText,
});
const noYears: Tagged<number> = { value: 'not_stated', evidence: null };
const yearsOf = (value: number, evidence: string): Tagged<number> => ({ value, evidence });

/** The level, after checking the evidence is the posting's own words. */
function level(input: TaggerInput, years: Tagged<number> = noYears): Level | 'not_stated' {
  const tag = tagLevel(input, years);
  if (tag.value === 'not_stated') {
    expect(tag.evidence).toBeNull();
  } else {
    expect(tag.evidence).not.toBeNull();
    expect(`${input.title}\n${input.descriptionText}`).toContain(tag.evidence);
  }
  return tag.value;
}

describe('tagLevel: title words', () => {
  it.each([
    ['Senior Quant Researcher - Equity Mid/Low Frequency', 'senior'],
    ['Quant Researcher - Mid-Frequency Trading', 'not_stated'],
    ['Quantitative Developer, High/Mid Frequency', 'not_stated'],
    ['Software Engineer (Mid/Senior)', 'mid'],
    ['Junior/Mid Backend Engineer', 'entry'],
  ] as const)('"mid" beside low, high or frequency is not a level ("%s")', (title, expected) => {
    expect(level(posting(title))).toBe(expected);
  });

  it('quotes the title word as evidence', () => {
    // greenhouse:stripe:8243615
    expect(tagLevel(posting('Staff Machine Learning Engineer, Radar'), noYears)).toEqual({
      value: 'staff_plus',
      evidence: 'Staff',
    });
  });

  it.each([
    // entry
    ['FPGA Engineering Intern (Summer 2027)', 'entry'], // ashby:reliable-robotics
    ['2027 Internship - Embedded Software Test Engineer', 'entry'], // lever:cirrus
    ['Spring 2027 Software Engineering Internship/Co-op', 'entry'], // greenhouse:xai
    ['Frontend Engineer - New Grad', 'entry'], // greenhouse:d3
    ['Junior Backend Developer (Node.js)', 'entry'], // lever:masterborn-2
    ['Sales Associate', 'entry'], // lever:boxlunch
    ['Veterinary Technician Student Externship - Des Moines, IA', 'entry'], // greenhouse:veterinaryemergencygroupst
    ['Claims Adjuster Trainee', 'entry'], // bulk
    ['Apprentice, Engineering', 'entry'], // bulk
    ['Working Student (f/m/d) Sales Operations Cloud', 'entry'], // bulk
    ['Werkstudent Recruiting & Early Careers (m/w/d)', 'entry'], // bulk
    ['Graduate Software Engineer', 'entry'], // bulk
    ['Software Developer (Entry Level)', 'entry'], // bulk
    ['Entry-Level Civil Engineer', 'entry'], // bulk
    ['Canada- Jr Software Engineer (SRE)', 'entry'], // bulk
    ['390 - Jr. Software Engineer', 'entry'], // bulk
    // mid
    ['Mid-level Fullstack Engineer (Typescript, Node, React)', 'mid'], // ashby:sosafe
    ['Intermediate .NET/C# developer- WORK', 'mid'], // workable:valsoft-corp
    ['Cloud Security Engineer Pleno (CGP) | SECOPS', 'mid'], // greenhouse:c6bank
    // senior
    ['Senior Frontend Engineer', 'senior'], // greenhouse:insurify
    ['Sr. Software Developer - Android Apps', 'senior'], // greenhouse:esri
    ['Lead Platform Engineer', 'senior'], // greenhouse:exiger
    ['Team Lead', 'senior'], // greenhouse:digitalassetcorp
    ['Cloud Data Architect - Relocation to Athens, Greece', 'senior'], // workable:peoplecert
    // staff_plus
    ['Principal Embedded Software Engineer', 'staff_plus'], // greenhouse:formlabs
    ['Director of Engineering', 'staff_plus'], // ashby:Zania
    ['Head of Developer Experience (DevEx)', 'staff_plus'], // lever:bloomon
    ['SVP - Data Engineering, Data Science & Analytics', 'staff_plus'], // greenhouse:axs
    ['VP of Engineering', 'staff_plus'], // bulk
    ['Clinical Psychologist Post Doctoral Fellow', 'staff_plus'], // bulk
  ] as const)('"%s" is %s', (title, expected) => {
    expect(level(posting(title))).toBe(expected);
  });

  it.each([
    ['Software Engineer, II - Data Engineering', 'mid'], // greenhouse:torcrobotics
    ['Software Engineer II', 'mid'], // ashby:hellopatient
    ['Software Engineer III', 'mid'], // bulk
    ['Software Engineer 2', 'mid'], // bulk (Lever)
    ['Software Engineer 3', 'mid'], // bulk
    ['Engineer IV - Special Projects', 'senior'], // ashby:kunin
    ['AI/ML Engineer I', 'entry'], // bulk (Lever)
  ] as const)('a grade numeral after the job noun: "%s" is %s', (title, expected) => {
    expect(level(posting(title))).toBe(expected);
  });

  it.each([
    'Senior Software Engineer I - Mobile Engineering - iOS', // ashby:surveymonkey
    'Senior Software Engineer II (Frontend) - Search Core', // greenhouse:rightmovecareers
    'Senior Endpoint Security Engineer I (6701)', // greenhouse:metrostarsystems
  ])('a level word outranks a grade numeral beside it: "%s" is senior', (title) => {
    expect(level(posting(title))).toBe('senior');
  });

  it.each([
    ['Full Stack Product Engineer (Senior/Staff)', 'senior'], // ashby:revin
    ['(Senior/Staff) Platform Engineer', 'senior'], // ashby:duna
    ['Research Scientist II/Senior Research Scientist, Medicinal Chemistry', 'mid'], // ashby:iambic-therapeutics
    ['(Junior/Medior) System Administrator (m/f/d)', 'entry'], // bulk
    ['Jr. Semi Sr. - QA Engineer (Data) – E-Learning', 'entry'], // bulk
    ['Staff / Senior Staff Software Engineer, Mobile', 'staff_plus'], // greenhouse:okx
  ] as const)('two level words take the lower: "%s" is %s', (title, expected) => {
    expect(level(posting(title))).toBe(expected);
  });

  it.each([
    ['Senior Staff Software Engineer', 'staff_plus'], // greenhouse:okx title part
    ['Senior Manager, Service Reliability/Software Engineering', 'senior'], // greenhouse:sonyinteractiveentertainmentglobal
    ['Senior Associate, Quality Assurance', 'senior'], // bulk
    ['Associate Director, R&D IT (Contract)', 'staff_plus'], // bulk
  ] as const)('words side by side are one rank: "%s" is %s', (title, expected) => {
    expect(level(posting(title))).toBe(expected);
  });

  it.each([
    'ISSB Technical Staff', // greenhouse:ifrsfoundation ("Staff" is a job category)
    'Member of Technical Staff', // ashby:eragon
    'Founding Research Engineer', // ashby:raindrop
    'Forward Deployed AI Engineer', // lever:palantir
    'Engineering Manager, ChatGPT Space', // ashby:openai
    'CTO (Chief Technology Officer)', // workable:valsoft-corp (not in the table)
    'Développeur(euse) JavaScript expérimenté(e)', // lever:sfeir ("experienced" is not a level word)
    'Applied Scientist / Research Engineer — Data Quality & Evaluation', // ashby:maxinsights
  ])('"%s" says nothing about level', (title) => {
    expect(level(posting(title))).toBe('not_stated');
  });

  it.each([
    'Mid-Market Account Executive - Southeast', // bulk
    'Customer Success Manager, Mid-Market', // bulk
    'Mid-Market Account Executive - Mid-Atlantic', // bulk
  ])('"Mid-Market" and "Mid-Atlantic" are not levels: "%s"', (title) => {
    expect(level(posting(title))).toBe('not_stated');
  });

  it('"Master" in a title is not a level word', () => {
    // lever:ciandt:13a2a540-1e69-45bf-9ff7-46100468b287
    expect(
      level(
        posting('[Job-31563] Senior/Master Data Developer (Databricks), Campinas, Brazil (Hybrid)'),
      ),
    ).toBe('senior');
  });
});

describe('tagLevel: years when the title has no level word', () => {
  it.each([
    // [id, title, years, phrase, level]: the bracket edges, each from a real posting
    [
      'greenhouse:d3',
      'Frontend Engineer',
      0,
      '0–2 years of experience in frontend development',
      'entry',
    ],
    [
      'lever:waveapps',
      'Software Engineer, DevOps',
      1,
      '1+ years of experience in a DevOps, Software Engineer, or Infrastructure role',
      'entry',
    ],
    [
      'greenhouse:atwellgroup',
      'Civil Engineer - Land Development',
      2,
      '2+ years of experience',
      'mid',
    ],
    [
      'greenhouse:capco',
      'Java Backend Engineer – AI',
      4,
      '4–6 years of hands-on software development experience',
      'mid',
    ],
    [
      'ashby:etched',
      'Infrastructure Engineer, Factory Acceleration',
      5,
      '5+ years of experience building and operating production infrastructure',
      'senior',
    ],
    [
      'greenhouse:scaleops',
      'Researcher',
      7,
      '7+ years of experience in engineering, systems research, or large-scale infrastructure roles',
      'senior',
    ],
    [
      'workable:valsoft-corp:E5E7AC3ABA',
      'CTO (Chief Technology Officer)',
      8,
      '8+ years in software engineering',
      'staff_plus',
    ],
    [
      'lever:redhorsecorp',
      'Data Scientist Subject Matter Expert (SME)',
      10,
      '10 years of experience as a Data Scientist, Data Engineer, or Developer',
      'staff_plus',
    ],
  ] as const)('%s: %s with %i years is %s', (_id, title, n, phrase, expected) => {
    expect(level(posting(title, `- ${phrase}`), yearsOf(n, phrase))).toBe(expected);
  });

  it('quotes the years phrase when the years decided', () => {
    // ashby:etched:38d0fd18-2ac1-4825-8182-5d235b266ea3
    const evidence = '5+ years of experience building and operating production infrastructure';
    expect(
      tagLevel(
        posting('Infrastructure Engineer, Factory Acceleration', `- ${evidence}.`),
        yearsOf(5, evidence),
      ),
    ).toEqual({ value: 'senior', evidence });
  });

  it('no title word and no years is not_stated', () => {
    // ashby:calder:def536e4-8ac4-42c9-be4a-a415af316119
    expect(level(posting('Software Engineer - Crowdsourcing Platform'))).toBe('not_stated');
  });
});

describe('tagLevel: when the title and the years disagree', () => {
  it.each([
    // [id, title, years, phrase, expected]
    [
      'greenhouse:verisign',
      'Senior Observability Engineer',
      10,
      '10+ years of experience',
      'staff_plus',
    ],
    [
      'workable:valsoft-corp:6AD7008307',
      'Intermediate Software Developer - Vpay',
      7,
      '7+ Years Overall Backend Development experience',
      'senior',
    ],
    [
      'ashby:kunin',
      'Engineer IV - Special Projects',
      10,
      '10+ years of progressively responsible R&D',
      'staff_plus',
    ],
  ] as const)(
    '%s: years one bracket above the title raise it ("%s", %i years)',
    (_id, title, n, phrase, expected) => {
      const tag = tagLevel(posting(title, `- ${phrase}`), yearsOf(n, phrase));
      expect(tag).toEqual({ value: expected, evidence: phrase });
    },
  );

  it.each([
    ['Senior Data Scientist', 2, 'A minimum of 2-4 years of experience', 'senior', 'Senior'],
    ['Staff Software Engineer, Canvas Logic & Execution', 7, '7+ years', 'staff_plus', 'Staff'],
    ['Lead Integration Build Engineer', 2, '2+ years of experience', 'senior', 'Lead'],
    ['Tech Lead - Shared Backend Services', 2, 'two years', 'senior', 'Lead'],
    ['Staff / Senior Staff Software Engineer, Mobile', 5, '5+ years', 'staff_plus', 'Staff'],
  ] as const)('years never lower the title ("%s", %i years)', (title, n, phrase, value, word) => {
    expect(tagLevel(posting(title, `- ${phrase}`), yearsOf(n, phrase))).toEqual({
      value,
      evidence: word,
    });
  });

  it.each([
    [
      'ashby:SKELAR',
      'Head of Engineering',
      4,
      'Маєш 4+ роки комерційного досвіду backend-розробки',
      'staff_plus',
      'Head of',
    ],
    [
      'ashby:eliseai',
      'Senior Software Engineer',
      1,
      '1+ years of experience in Java, C#, Go, or Python',
      'senior',
      'Senior',
    ],
  ] as const)(
    '%s: two brackets apart, the title wins ("%s", %i years)',
    (_id, title, n, phrase, expected, word) => {
      const tag = tagLevel(posting(title, `- ${phrase}`), yearsOf(n, phrase));
      expect(tag.value).toBe(expected);
      expect(tag.evidence?.toLowerCase()).toBe(word.toLowerCase());
    },
  );

  it('when they agree the title word is the evidence', () => {
    // greenhouse:smartlyio:5790147004
    const phrase = '5+ years of experience in data science or applied machine learning';
    expect(tagLevel(posting('Senior Data Scientist', `- ${phrase}`), yearsOf(5, phrase))).toEqual({
      value: 'senior',
      evidence: 'Senior',
    });
  });
});

describe('tagLevel: a level asked for in the description (decision 7)', () => {
  it.each([
    [
      'ashby:Reaktor',
      'Mobile Developer',
      "Reaktor's tech community is looking for an experienced Senior Native Mobile Developer to join our Gaming & Entertainment Business Unit in Helsinki.",
      'senior',
    ],
    [
      'ashby:GigaML',
      'Mobile Engineer',
      "We're looking for a Staff Software Engineer to own our iOS and Android SDKs",
      'staff_plus',
    ],
    [
      'greenhouse:beyondtrust',
      'Front-End Engineer, UX/UI',
      'This is a hands-on, mid-level individual contributor role for an engineer who is strong in React, TypeScript and Next.js',
      'mid',
    ],
    [
      'ashby:embedding-vc',
      'AI Research Scientist',
      'We are looking for a Senior / Staff AI Research Scientist, Foundation Models to advance robotic embodied intelligence.',
      'senior',
    ],
  ] as const)('%s: "%s" with "%s" is %s', (_id, title, text, expected) => {
    expect(level(posting(title, text))).toBe(expected);
  });

  it('several levels asked take the lowest (decision 8): "from Graduate to Senior" is entry', () => {
    // greenhouse:canonical:2925180
    expect(
      level(
        posting(
          'Ubuntu Security Engineer',
          'We are looking for candidates across all levels of experience, from Graduate to Senior.',
        ),
      ),
    ).toBe('entry');
  });

  it('"Junior and senior levels" is entry', () => {
    // workable:valsoft-corp:EE42775BE3
    expect(
      level(
        posting(
          'Développeur(se) logiciel IA | AI Software Developer',
          'Location: Montreal, hybrid possible. Junior and senior levels.',
        ),
      ),
    ).toBe('entry');
  });

  it('mid-level and junior-level candidates is entry', () => {
    // greenhouse:eh2:4728069005
    expect(
      level(
        posting(
          'Power Electronics Engineer',
          '- For mid-level candidates, 3+ years of relevant industry experience in power electronics; strong academic, project, or internship experience in power electronics will be considered for junior-level candidates',
        ),
      ),
    ).toBe('entry');
  });

  it('a Principal ask and "open to hiring Senior Engineers" is senior', () => {
    // lever:coretechsecurity:855010db-953c-448e-a2b1-8197cd865f11
    expect(
      level(
        posting(
          'Integration and Test Engineer',
          "As our projects increasingly bring together multiple technologies and engineering disciplines, we are looking for a Principal Systems Engineer, operating as the systems architect.\nWe're open to hiring Senior Engineers ready to take the step up to Principal or already established Principal Engineers, salary will be reflected on experience.",
        ),
      ),
    ).toBe('senior');
  });

  it('years do not lower an asked level either', () => {
    // lever:Yassir:138469dc-2188-4d75-aecb-e0a7ec95b604
    const phrase = 'at least 2 years of experience';
    expect(
      level(
        posting(
          'Mobile iOS Engineer (Mobility)',
          `We are looking for a senior iOS developer to join our tech hub in Berlin and support our growth and expansion.\n- Must have technical skills with ${phrase}`,
        ),
        yearsOf(2, phrase),
      ),
    ).toBe('senior');
  });

  it.each([
    [
      'lever:waveapps',
      'Software Engineer, DevOps',
      'Senior Software Engineers work in cross-functional teams',
    ],
    [
      'lever:circadiahealth',
      'Engineering Manager',
      '- 5+ years as a senior engineer before managing, and current enough to review a design',
    ],
    [
      'ashby:beamery',
      'Data Scientist',
      '- A minimum of 2-4 years of experience as a Data Scientist, Senior Data Scientist (or a similar role) in an AI startup',
    ],
    [
      'greenhouse:tenstorrent',
      'Application Security Engineer',
      'We welcome candidates at various experience levels for this role.',
    ],
  ] as const)('%s: a mention of senior people is not an ask: "%s"', (_id, title, text) => {
    expect(level(posting(title, text))).toBe('not_stated');
  });

  it('a "level:" line with no level word in it leaves the level to the years', () => {
    // greenhouse:turing:6192729004
    const phrase = '8+ years';
    expect(
      tagLevel(
        posting('Forward-Deployed AI Engineer', `Experience Level: ${phrase}`),
        yearsOf(8, phrase),
      ),
    ).toEqual({ value: 'staff_plus', evidence: phrase });
  });

  it('the title word wins over a level named in the description', () => {
    // workable:valsoft-corp:C92244CB4E
    expect(
      level(
        posting(
          'Intermediate .NET/C# developer- WORK',
          'Aspire Software is looking for a Senior .NET/C# developer to join our team in Lebanon.',
        ),
      ),
    ).toBe('mid');
  });
});

describe('tagLevel: speed', () => {
  it('reads a 200 KB description in under 100 ms (no runaway regex)', () => {
    // A real ask line (lever:coretechsecurity) repeated, then a 200 KB line of near-matches with no breaks.
    const ask = "We're open to hiring Senior Engineers ready to take the step up to Principal.\n";
    const many = ask.repeat(Math.ceil(200_000 / ask.length));
    const oneLine = 'looking for a an experienced talented level-level from to and '.repeat(3_200);
    // Warm up on one short line first, so regex compilation is not timed; take the best of three runs,
    // so a garbage-collection pause is not either. A runaway regex is slow on every run.
    tagLevel(posting('Integration and Test Engineer', ask), noYears);
    for (const descriptionText of [many, oneLine]) {
      const runs = [0, 1, 2].map(() => {
        const start = performance.now();
        tagLevel(posting('Integration and Test Engineer', descriptionText), noYears);
        return performance.now() - start;
      });
      expect(Math.min(...runs)).toBeLessThan(100);
    }
  });
});
