import { describe, expect, it } from 'vitest';
import type { TaggerInput } from './types.js';
import { tagYears } from './years.js';

// Every description below is trimmed from a real posting in evals/tagger/tune.json (id in the comment).
const posting = (title: string, descriptionText: string): TaggerInput => ({
  title,
  locationText: null,
  descriptionText,
});

/** The value, after checking the evidence is the posting's own words. */
function years(input: TaggerInput): number | string {
  const tag = tagYears(input);
  if (tag.value === 'not_stated') {
    expect(tag.evidence).toBeNull();
  } else {
    expect(tag.evidence).not.toBeNull();
    expect(input.descriptionText).toContain(tag.evidence);
  }
  return tag.value;
}

describe('tagYears: plain asks', () => {
  it('reads "10+ years of experience" as 10 and quotes the years phrase', () => {
    // greenhouse:stripe:8243615
    const input = posting(
      'Staff Machine Learning Engineer, Radar',
      'What you need\n- 10+ years of experience developing, evaluating, and deploying machine learning models in a production environment.',
    );
    expect(tagYears(input)).toEqual({
      value: 10,
      evidence:
        '10+ years of experience developing, evaluating, and deploying machine learning models in a production environment',
    });
  });

  it('a posting with no years figure is not_stated', () => {
    // ashby:granola:13e11445-b17a-457e-8e9c-9721fe3b545b ("Extensive experience" has no number)
    expect(
      years(
        posting(
          'Security Engineer',
          '- Extensive experience securing cloud infrastructure and SaaS applications.',
        ),
      ),
    ).toBe('not_stated');
  });

  it.each([
    // [id, title, line, years]
    [
      'greenhouse:fanduel:8325675',
      'Senior Software Engineer',
      '- 5 or more years of software development experience.',
      5,
    ],
    [
      'greenhouse:arxroboticsgmbh:5036681101',
      'Senior Systems Engineer',
      '- At least six years of professional experience applying systems engineering to complex technical systems.',
      6,
    ],
    [
      'workable:valsoft-corp:7B2B6A4B56',
      'AI Product Developer',
      '- Three or more years of software development experience, including hands-on experience building products.',
      3,
    ],
    [
      'lever:dijital-team-pty-ltd:0ad45c63-5ecf-4e86-bf9b-2c99937997c5',
      'Senior Systems L3 Engineer - M365',
      'Minimum five years of relevant experience across IT engineering, systems administration, or technical support.',
      5,
    ],
    [
      'lever:clearedge:6da8e66e-b8e4-48fd-b80c-5893db33269a',
      'Senior Software Engineer',
      "- Bachelor’s degree in Computer Science or related discipline plus fourteen (14) years of software engineering experience in a Linux environment (4 additional years of experience may substitute for a Bachelor's degree)",
      14,
    ],
    [
      'ashby:nudge:056c2efa-cde6-4630-b320-e63ffe6a2f38',
      'Quality Systems Engineer',
      'We are looking for quality systems engineers with at least 2 years of industry experience.',
      2,
    ],
    [
      'greenhouse:turing:6192729004',
      'Forward-Deployed AI Engineer',
      'Experience Level: 8+ years',
      8,
    ],
    [
      'greenhouse:ddome:8602650002',
      'Senior Security Engineer',
      'You bring a strong technical security foundation (+7 years) across application security, cloud and infrastructure security.',
      7,
    ],
    [
      'greenhouse:astranis:4727979006',
      'Hardware Test Engineer',
      '- 2+ years testing power electronics, avionics, or other high-reliability electronic hardware.',
      2,
    ],
    [
      'workable:peoplecert:58A98DBF21',
      'Commercial Head of DevOps',
      '- Over 12–15 years’ experience in business development, commercial leadership, or strategic partnerships.',
      12,
    ],
  ])('%s: reads the ask in "%s"', (_id, title, line, expected) => {
    expect(years(posting(title, line))).toBe(expected);
  });
});

describe('tagYears: ranges give the low end', () => {
  it.each([
    ['greenhouse:capco:8268408', '- 4–6 years of hands-on software development experience', 4],
    [
      'greenhouse:sphinxdefense:5294849008',
      '- You have 3-5+ years’ of progressively responsible software engineering experience',
      3,
    ],
    [
      'workable:valsoft-corp:5390BAD9A7',
      '- 1 to 3 years of professional software development experience (post-studies) on a team: code review, version control, testing',
      1,
    ],
    [
      'ashby:alljoined:537a054c-18ad-4e66-ab7a-178d1fe53ada',
      '- A bachelor’s or master’s degree in computer science and five to seven years of experience in industrial machine learning research',
      5,
    ],
    ['lever:dempseyuniform-2:88b56f71', '- 0-3 years of professional experience', 0],
    ['greenhouse:specialty1:4729479006', '- At least 1-2+ years of nursing experience.', 1],
  ])('%s', (_id, line, expected) => {
    expect(years(posting('Engineer', line))).toBe(expected);
  });
});

describe('tagYears: approximate and partial years', () => {
  it('approximate years are a plain ask (decision 13): "Around 1 year" is 1', () => {
    // lever:masterborn-2:449dab93-d089-4094-ab7e-1cea3e2ad4d1
    expect(
      years(
        posting(
          'Junior Backend Developer (Node.js)',
          '- Around 1 year of commercial experience in web development',
        ),
      ),
    ).toBe(1);
  });

  it('months of experience count as 0 years (decision 6)', () => {
    // greenhouse:xai:5252108007
    expect(
      years(
        posting(
          'Spring 2027 Software Engineering Internship/Co-op',
          'BASIC QUALIFICATIONS:\n- Must be enrolled in a bachelor’s degree or graduate program\n- 3+ months of software programming or development experience',
        ),
      ),
    ).toBe(0);
  });

  it('months that are not an experience ask are not years', () => {
    // lever:vohra:b6b606e8-56d2-478e-98db-f07f1b6de104
    expect(
      years(
        posting(
          'Hospitalist - St. Louis, MO',
          '• Paid Training is provided during onboarding + 6 months wound care fellowship',
        ),
      ),
    ).toBe('not_stated');
  });

  it('"3.5 years" is never read as 5, and a history line is not an ask', () => {
    // ashby:hellopatient:d717b4fa-da1a-4245-8b2c-600a0213de9b
    expect(
      years(
        posting(
          'Software Engineer II',
          "- 3+ years of professional software engineering experience building and shipping production applications.\nOur founding team spent 3.5 years scaling Carbon Health's technology during hypergrowth.",
        ),
      ),
    ).toBe(3);
  });
});

describe('tagYears: company history is not a requirement', () => {
  it.each([
    [
      'greenhouse:point72:8932968002',
      'Building on more than 30 years of investing experience, Point72 seeks to deliver superior returns for its investors.',
    ],
    [
      'greenhouse:axs:8524201002',
      'For more than 20 years, AEG has played a pivotal role in transforming sports and live entertainment.',
    ],
    [
      'lever:ciandt:13a2a540-1e69-45bf-9ff7-46100468b287',
      'With 30 years of experience in technological transformation, we accelerate innovation with expertise in Agentic SDLC.',
    ],
    [
      'workable:obdeleven:30C50A7A83',
      'For over 10 years, we’ve been building powerful yet simple diagnostic and customization tools for car lovers worldwide.',
    ],
    [
      'greenhouse:orcasecurity:6230798004',
      '- High-growth: Over the past seven years, we’ve consistently achieved milestones that take other companies a decade or more.',
    ],
    [
      'ashby:footprint:3122af29-ce88-467b-a5fd-643bf84952e0',
      "That's four years of identity infrastructure sitting under the agent, and it's the part nobody can bolt on later.",
    ],
    [
      'ashby:footprint:3122af29-ce88-467b-a5fd-643bf84952e0',
      "1 Year: You've driven a major product initiative end to end.",
    ],
    [
      'ashby:radiant-industries:36a3f487-01ba-4bff-a838-7eef2a162366',
      'The backend systems you’ll develop will be used by engineers and operators to design, monitor, and analyze the first new reactor design in 50 years.',
    ],
    [
      'ashby:nevis:0cb7ff64-7130-43c2-aadc-f49e15d6f6f8',
      'Nevis was founded by an exceptional team of ex-Revolut executives and has raised $110 million in just two years , including a $70 million Series B led by EQT Ventures & Growth',
    ],
    ['greenhouse:pdtpartners:5403145', 'PDT Partners has a stellar 30+ year track record.'],
    [
      'greenhouse:questdefensesystemssolutionsinc:5152040007',
      'With over 25 years of aerospace and defense engineering expertise, our commitment to delivering high-quality, transformative solutions sets us apart',
    ],
    [
      'greenhouse:atwellgroup:5277269007',
      '- Ten consecutive years in a row as a “Best Place to Work” by Zweig Group (#11)',
    ],
  ])('%s: "%s" is not_stated', (_id, line) => {
    expect(years(posting('Engineer', line))).toBe('not_stated');
  });

  it('company history in a list item is still history: "TTG has more than 25 years" next to "7+ years" asked gives 7', () => {
    // workable:valsoft-corp:1CCF80EBE6
    expect(
      years(
        posting(
          'Senior Developer',
          '- 7+ years of professional software development experience, including significant ownership of production full-stack applications.\n- Bring your experience, and keep growing it. TTG has more than 25 years of direct selling technology experience while continuing to modernize our platforms, practices, and approach to solving complex client problems.',
        ),
      ),
    ).toBe(7);
  });
});

describe('tagYears: benefits, age, recency and adjectives are not requirements', () => {
  it.each([
    [
      'greenhouse:lightningai:7690402003',
      '- Sabbatical Program: Four weeks of paid sabbatical leave after four years of service.',
    ],
    [
      'lever:coretechsecurity:855010db-953c-448e-a2b1-8197cd865f11',
      '- Level up with an extra day of holiday per year, up to an extra 5 days, starting from 2 years’ service.',
    ],
    [
      'ashby:mercor:44cf5f07-342d-4f64-9062-3617beb88b31',
      '- Generous equity grant vested over 4 years',
    ],
    [
      'lever:boxlunch:62c61b4c-d3c3-4c5c-a40c-d9b7f5055792',
      "- You'll have to be at least 16 years of age to join the fandom force",
    ],
    [
      'lever:ciandt:13a2a540-1e69-45bf-9ff7-46100468b287',
      '- Proven hands on experience with data pipeline development and ETL/ELT processes using Databricks within the last 2 years.',
    ],
    [
      'lever:finch:d7f9be31-6420-4b25-b565-db103be26afc',
      '- Competitive equity with a 10-year exercise window',
    ],
    [
      'greenhouse:atwellgroup:5277269007',
      '- Bachelor’s degree in engineering from an accredited four-year college or university.',
    ],
    [
      'ashby:radiant-industries:36a3f487-01ba-4bff-a838-7eef2a162366',
      'Ship it back and we refuel for a 20 year operating life.',
    ],
    [
      'ashby:radiant-industries:36a3f487-01ba-4bff-a838-7eef2a162366',
      '1 MW can power 1000 homes for five years.',
    ],
    [
      'lever:circadiahealth:b27e65cd-fa16-41ed-897b-e56fa54eee7c',
      'Our engineering team is small, senior, and fast, and it supports a platform holding 70,000 years of continuous vital signs joined to clinical records from more than 400,000 patients.',
    ],
  ])('%s: "%s" is not_stated', (_id, line) => {
    expect(years(posting('Engineer', line))).toBe('not_stated');
  });

  it('a figure over 30 is never a years requirement', () => {
    // 2026-11-28 bulk fetch, greenhouse/abbyy.json.gz (a company bullet; no tune item has one)
    expect(
      years(
        posting(
          'Software Engineer',
          '- We are a company with more than 35 years of experience in the technology market;',
        ),
      ),
    ).toBe('not_stated');
  });
});

describe('tagYears: found in the bulk fetch, outside the tune set', () => {
  it('"during previous three years" is a span of time, not an ask', () => {
    // 2026-11-28 bulk fetch, greenhouse/ridemobilityllc, Field Service Technician
    expect(
      years(
        posting(
          'Field Service Technician',
          '- License: Must possess a valid driver’s license in home state and no more than one infraction during previous three years. Class B with Passenger Endorsement preferred.',
        ),
      ),
    ).toBe('not_stated');
  });

  it('years in an "if" sentence are not asked: "If you have spent 10 or 20 years ..., this is not the role"', () => {
    // 2026-11-28 bulk fetch, greenhouse/underscoremarketing, Marketing and Communications Manager
    expect(
      years(
        posting(
          'Marketing and Communications Manager',
          'This is a hands-on execution role, not a marketing strategy role. We are looking for someone with approximately four years of marketing experience who wants to roll up their sleeves and do the work. If you have spent 10 or 20 years leading marketing strategy and teams, this is not the role we are hiring for.',
        ),
      ),
    ).toBe(4);
  });

  it('"21yrs. of age" is an age, even with a full stop after "yrs"', () => {
    // 2026-11-28 bulk fetch, greenhouse/residential, Residential Counselor I/II - Beeler House
    expect(
      years(
        posting(
          'Residential Counselor I/II - Beeler House 5p-10p Mon-Friday - Team 650',
          'EXPERIENCE:\n- One year of mental health experience or in related field preferred. Must be 21yrs. of age to apply.',
        ),
      ),
    ).toBe('not_stated');
  });

  it('"an hour" is pay, not French years', () => {
    // 2026-11-28 bulk fetch, Maintenance Technician
    expect(
      years(
        posting('Maintenance Technician', '25 - 35 an hour, perhaps more depending on experience'),
      ),
    ).toBe('not_stated');
  });

  it('"preferred but not required" closing the sentence softens the years before it', () => {
    // 2026-11-28 bulk fetch, greenhouse/leadingedgespecializeddentistry, Periodontist
    expect(
      years(
        posting(
          'Periodontist',
          '- New grads welcome to apply! 1-2 years of Clinical Experience post-residency, preferred but not required',
        ),
      ),
    ).toBe('not_stated');
  });

  it('"preferred" closing the sentence softens the years before it', () => {
    // 2026-11-28 bulk fetch, lever/akicita-cyber, Family Practice Physician
    expect(
      years(
        posting(
          'Family Practice Physician',
          'Experience:\n-Minimum 2 years of clinical experience in outpatient, primary care, or urgent/walk-in care settings preferred\n-Experience in rural, tribal, or underserved communities strongly preferred',
        ),
      ),
    ).toBe('not_stated');
  });
});

describe('tagYears: preferred-only years are not requirements', () => {
  it.each([
    [
      'greenhouse:exiger:6230921004 (typically)',
      '- Typically 10+ years of engineering experience, including 3+ years as a technical lead on cross-team programs.',
    ],
    [
      'ashby:joinpogo:fcac7c25-5320-4c03-907c-d2d40fd0ffaf (likely)',
      '- Likely have 2-4 years of professional full-stack software development experience',
    ],
    [
      'workable:valsoft-corp:D3C9676AE7 (suggested)',
      '- Solid experience in functional testing of enterprise/business applications (suggested: 2/3 years)',
    ],
    [
      'greenhouse:torcrobotics:8649374002 (typically acquired)',
      '- Bachelor’s Degree in Computer Science plus demonstrates competences typically acquired through 4+ years of experience or;',
    ],
    [
      'lever:provectus:b64e8c1a-d82f-4cef-9579-d726b565f8d8 (typically)',
      '- Typically 6+ years building software, a substantial share of it writing production code you were accountable for.',
    ],
  ])('%s', (_id, line) => {
    expect(years(posting('Engineer', line))).toBe('not_stated');
  });

  it('"Ideally 8 to 11 years" is preferred, and the one plain ask (3 years) is the minimum', () => {
    // greenhouse:mongodb:8120181
    expect(
      years(
        posting(
          'Senior Solutions Architect',
          '- Ideally 8 to 11 years of related experience in a customer-facing role, with 5 to 7 years of experience in pre-sales with enterprise software\n- Minimum of 3 years of experience with modern scripting languages such as Python, Node.js, or SQL',
        ),
      ),
    ).toBe(3);
  });

  it('a softener after the number does not cancel it: "5+ years shipping production software, ideally payments" is 5', () => {
    // ashby:polygon-labs:b113cd97-5c66-48a1-8949-8a748becad47
    expect(
      years(
        posting(
          'Forward Deployed Engineer, Payments',
          '- 5+ years shipping production software, ideally payments.',
        ),
      ),
    ).toBe(5);
  });

  it('"(PostgreSQL preferred)" is about Postgres, not the years', () => {
    // ashby:mia-labs:f2070fc9-f7ef-403c-a614-86281131347f
    expect(
      years(
        posting(
          'Senior Solutions Engineer',
          '- 5+ years of professional software engineering experience with strong Python fundamentals and relational database experience (PostgreSQL preferred).',
        ),
      ),
    ).toBe(5);
  });

  it('a "(preferred)" label before the years cancels them, leaving the required 8', () => {
    // greenhouse:coreweave:4729315006
    expect(
      years(
        posting(
          'Engineering Manager, Object Storage Control Plane',
          '- Years of Experience: 8+ years in software engineering with 1+ years managing engineers\n- Years of Experience (preferred): 5+ years building storage, metadata, or distributed control plane systems',
        ),
      ),
    ).toBe(8);
  });

  it.each([
    [
      'greenhouse:bgbx:8330996',
      'Preferred Qualifications\n- 12+ years of professional experience, including at least 5 years leading complex transformation.',
    ],
    [
      'ashby:graymatter-robotics:cdb08439-5846-4c47-ae77-37fdd9ea099d',
      'Bonus Points\n- 2 to 3 years of hands-on robotics experience, ideally with industrial robot cells.',
    ],
    [
      'greenhouse:xai:5252108007',
      'PREFERRED SKILLS AND EXPERIENCE:\n- GPA of 3.5 or above\n- 6+ months experience developing and deploying software',
    ],
  ])('%s: years under a preferred heading are not_stated', (_id, text) => {
    expect(years(posting('Engineer', text))).toBe('not_stated');
  });

  it('a new section heading after the preferred one makes years count again', () => {
    // 2026-11-28 bulk fetch, lever/getwingapp 7faf456a (no tune item has a preferred section first)
    expect(
      years(
        posting(
          'Full-Stack Developer',
          'Nice to Have\n- Experience with DevOps (CI/CD, pipelines, GitHub Actions).\n- Understanding of system architecture and scalability.\nQualifications\n- Bachelor’s degree in Computer Science, Engineering, or equivalent experience.\n- 2–6+ years of full-stack development experience.',
        ),
      ),
    ).toBe(2);
  });

  it('"Desired" is the main list when the posting has no other requirements heading', () => {
    // greenhouse:calahealth:6176096004
    expect(
      years(
        posting(
          'Senior Firmware Engineer, Research',
          'Specific Responsibilities:\nDesired Skills and Experience\n- 5+ years developing embedded firmware, including low-power and small-footprint designs.\nNice to Have',
        ),
      ),
    ).toBe(5);
  });

  it('"Desired" is preferred when the posting also has a requirements heading', () => {
    // workable:valsoft-corp:9B9D7ED0BF
    expect(
      years(
        posting(
          'Senior .NET/C# Developer',
          'Requirements\nRequirements:\nTechnical Skills\nSoft Skills\nDesired Experience\n- Bachelor’s degree in computer science, engineering, or related field (or equivalent practical experience).\n- 7+ years of experience in software development, with a focus on .NET/C#.',
        ),
      ),
    ).toBe('not_stated');
  });
});

describe('tagYears: one overall figure among several', () => {
  it('one skill’s years do not lower the overall figure: 5 overall and 2 for cloud gives 5', () => {
    // greenhouse:smartlyio:5790147004
    expect(
      years(
        posting(
          'Senior Data Scientist',
          '- 5+ years of experience in data science or applied machine learning\n- 2+ years of experience working with cloud infrastructure such as AWS or GCP',
        ),
      ),
    ).toBe(5);
  });

  it('"10+ combined years" is an overall figure above one skill’s 5+ years', () => {
    // greenhouse:andurilindustries:5265139007
    expect(
      years(
        posting(
          'Manager, Product Quality Engineering - Bolt',
          '- Minimum 5+ years of experience leading organizations including teams of direct report engineers\n- Minimum total of 10+ combined years of experience working in technical/engineering disciplines related to product quality/engineering',
        ),
      ),
    ).toBe(10);
  });

  it('the only figure may be one skill’s: "3+ years ... with React Native" is 3', () => {
    // ashby:partiful:0a8ff10d-0adb-4978-830b-f2901321302c
    expect(
      years(
        posting(
          'App Infrastructure (React Native) Engineer',
          '- 3+ years of experience building mobile applications with React Native\n- 14 paid holidays throughout the calendar year',
        ),
      ),
    ).toBe(3);
  });

  it('a degree substitute is not the requirement: "OR 2+ years ... in lieu of a degree" and "1+ years" give 1', () => {
    // greenhouse:spacex:8763489002
    expect(
      years(
        posting(
          'Full Stack Software Engineer, Developer Systems',
          "BASIC QUALIFICATIONS:\n- Bachelor's degree in computer science, engineering, math, or scientific discipline; OR 2+ years of professional experience building software in lieu of a degree\n- 1+ years of experience in full stack development",
        ),
      ),
    ).toBe(1);
  });

  it('years asked only of a higher level of candidate are not the minimum', () => {
    // greenhouse:eh2:4728069005 (junior-level candidates need no years)
    expect(
      years(
        posting(
          'Power Electronics Engineer',
          '- For mid-level candidates, 3+ years of relevant industry experience in power electronics; strong academic, project, or internship experience in power electronics will be considered for junior-level candidates',
        ),
      ),
    ).toBe('not_stated');
  });
});

describe('tagYears: years by degree use the Bachelor’s figure (decision 4)', () => {
  it('8 with a Bachelor’s, 7 with a Master’s, 6 with a Doctorate gives 8', () => {
    // greenhouse:grvty:4418312009
    expect(
      years(
        posting(
          'AI/ML Engineer',
          '- Minimum 8 years of experience with a Bachelor’s degree;\n- or 7 years of experience with a Masters degree;\n- or 6 years of experience with a Doctorate',
        ),
      ),
    ).toBe(8);
  });

  it('a Master’s-only figure is not the Bachelor’s path: PhD or Master’s with 4+ years is not_stated', () => {
    // ashby:embedding-vc:930fea63-4fcb-4b84-96ec-9aa5da111329
    expect(
      years(
        posting(
          'AI Research Scientist',
          "• PhD degree in Machine Learning, Robotics, or related field, or Master's degree with 4+ years of relevant experience.",
        ),
      ),
    ).toBe('not_stated');
  });

  it.each([
    [
      'greenhouse:sbenergy:6122844004',
      '- Bachelor’s degree with 6-9 years, master’s degree with 5+ years, or PhD with 4+ years of relevant experience',
      6,
    ],
    [
      'greenhouse:grvty:4401904009',
      '- Bachelor’s degree in a STEM field (Systems Engineering, Aerospace Engineering, Computer Science, or related discipline) with 15+ years of relevant engineering experience (or Master’s degree with 13+ years).',
      15,
    ],
    [
      'greenhouse:varicent:5457451008',
      "- Minimum of 8 years of related experience in Security Engineering, Security Operations, or Incident Response; or 6 years with a Master's degree; or an equivalent combination of education and experience.",
      8,
    ],
  ])('%s', (_id, text, expected) => {
    expect(years(posting('Engineer', text))).toBe(expected);
  });
});

describe('tagYears: other languages', () => {
  it('Korean "5년 이상 ... 경험" is 5', () => {
    // ashby:42dot:1cfd36d5-26ce-4928-be2a-712c125d6d71
    expect(
      years(
        posting(
          'SW Test Engineer (편의)',
          '- 5년 이상 자동차 소프트웨어 기능/성능 평가 업무 경험을 보유하신 분',
        ),
      ),
    ).toBe(5);
  });

  it('a Korean year date ("2015년") is not years of experience', () => {
    // greenhouse:tosscareers:6288478003
    expect(
      years(
        posting(
          '서버 개발자 (생산성) (Server Developer)',
          '- 2015년 간편송금 서비스를 시작으로, 금융 현황 조회, 만보기, 행운퀴즈 등 50종 이상의 다양한 서비스를 제공해요.',
        ),
      ),
    ).toBe('not_stated');
  });

  it('French "7 à 14 ans d’expérience" is 7; "depuis 15 ans" and "20 ans d’historique" are not asks', () => {
    // lever:theodo:8649d15a-4a4e-4b63-96cb-ee50d073fa61
    expect(
      years(
        posting(
          'Engineering Manager - CDI Paris - Theodo Cloud',
          'Theodo connait une croissance exceptionnelle depuis 15 ans : nos équipes rassemblent plus de 750 Theodoers.\nAprès 2 mois de cadrage, les équipes Theodo ont piloté une approche design-to-cost permettant de modulariser la plateforme et de migrer 20 ans d’historique en 14 mois, dans le respect du budget et du planning.\nPerspectives d’évolution moyen terme (1 - 2 ans) :\n- 7 à 14 ans d’expérience professionnelle, avec une expérience confirmée en management d’équipes tech.',
        ),
      ),
    ).toBe(7);
  });

  it('French "Minimum 2 ans d’expérience" is 2', () => {
    // workable:eos-imaging:E66BF0A051
    expect(
      years(
        posting(
          'Software Test Engineer H/F',
          '- Minimum 2 ans d’expérience en tests logiciels, vérification logicielle ou assurance qualité logicielle.',
        ),
      ),
    ).toBe(2);
  });

  it('a French figure with no experience word is not an ask: "15 ans de partenariat" is not_stated', () => {
    // lever:sfeir:3dedba78-474e-40f9-b427-8c769c0678a0
    expect(
      years(
        posting(
          'Développeur(euse) JavaScript expérimenté(e)',
          '15 ans de partenariat avec Google Cloud, Partner of the Year à plusieurs reprises.',
        ),
      ),
    ).toBe('not_stated');
  });

  it('Portuguese child-care ages are not years of experience', () => {
    // greenhouse:stonepatrocina:7991146003
    expect(
      years(
        posting(
          'Agente Stone - Consultor(a) Comercial Externo',
          '👶 Auxílio Creche (para crianças até 5 anos e 11 meses)',
        ),
      ),
    ).toBe('not_stated');
  });

  it('Ukrainian "4+ роки комерційного досвіду" is 4', () => {
    // ashby:SKELAR:97f811ca-b7a4-45d4-9a36-9a3c57156dce
    expect(
      years(
        posting(
          'Head of Engineering',
          '• Маєш 4+ роки комерційного досвіду backend-розробки, зокрема на PHP, та 2+ роки роботи з Laravel.\n• Маєш 2+ роки управлінського досвіду та керував технічною командою від 5 людей.',
        ),
      ),
    ).toBe(4);
  });
});

describe('tagYears: evidence and edge rules', () => {
  it('the evidence runs from the number to the end of its clause', () => {
    // greenhouse:ddome:8602650002
    const input = posting(
      'Senior Security Engineer',
      'You bring a strong technical security foundation (+7 years) across application security, cloud and infrastructure security.',
    );
    expect(tagYears(input)).toEqual({ value: 7, evidence: '+7 years' });
  });

  it('of two equal figures the first is quoted', () => {
    // greenhouse:affirm:8040271003
    const input = posting(
      'Staff Software Engineer, Fullstack (Card Experiences)',
      '- This is a full stack role. You have 8+ years of experience designing, developing and launching backend systems at scale using languages like Python or Kotlin.\n- You have a total of 8+ years of experience as a software engineer.',
    );
    expect(tagYears(input)).toEqual({
      value: 8,
      evidence:
        '8+ years of experience designing, developing and launching backend systems at scale using languages like Python or Kotlin',
    });
  });

  it('a number that starts a plain line is an ask: "12+ years of experience in Solution Architecture"', () => {
    // lever:neuron7:334c2ee0-2d8a-4c35-a65b-31b7f1c74fc4
    expect(
      years(
        posting(
          'Solution Architect – Salesforce Field Service & AI (GenAI / LLM)',
          '12+ years of experience in Solution Architecture / Enterprise Systems',
        ),
      ),
    ).toBe(12);
  });

  it('"preferably" early in the sentence softens only its own phrase, not the years later on', () => {
    // greenhouse:questdefensesystemssolutionsinc:5152040007
    expect(
      years(
        posting(
          'Mechanical Design Engineer-Externals (Secret Clearance)',
          '- Proven experience in mechanical design engineering, preferably in aerospace or aviation industries, with a focus on aircraft engine externals design with 3-6 years of experience.',
        ),
      ),
    ).toBe(3);
  });

  it('a bare "(preferred)" right after the years softens them', () => {
    // greenhouse:paypay:4089251004 (the posting's 5-year line is the requirement; this one is read as preferred)
    expect(
      years(
        posting(
          'Frontend Engineer',
          '- At least 1 year of industry experience with VueJS (preferred), or React.',
        ),
      ),
    ).toBe('not_stated');
  });
});

describe('tagYears: speed', () => {
  it('tags a 200 KB description in under 100 ms (no runaway regex)', () => {
    // Real lines from greenhouse:smartlyio and lever:theodo, repeated; then a 200 KB line with no breaks made of
    // near-matches (numbers, "years", commas and softeners with nothing joining them), the worst case for the scanner.
    const lines =
      '- 5+ years of experience in data science or applied machine learning\nTheodo connait une croissance exceptionnelle depuis 15 ans : nos équipes rassemblent plus de 750 Theodoers.\n';
    const many = lines.repeat(Math.ceil(200_000 / lines.length));
    const oneLine = '5 5 5 years years , , ideally 1 1 '.repeat(6_000);
    // Warm up on one short line first, so regex compilation is not timed; take the best of three runs,
    // so a garbage-collection pause is not either. A runaway regex is slow on every run.
    tagYears(posting('Senior Data Scientist', lines));
    for (const descriptionText of [many, oneLine]) {
      const runs = [0, 1, 2].map(() => {
        const start = performance.now();
        tagYears(posting('Senior Data Scientist', descriptionText));
        return performance.now() - start;
      });
      expect(Math.min(...runs)).toBeLessThan(100);
    }
  });
});
