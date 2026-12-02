import { describe, expect, it } from 'vitest';
import { SKILLS } from '../skills/index.js';
import longest from './__fixtures__/skills-longest-tune-posting.json' with { type: 'json' };
import { createSkillMatcher, tagSkills } from './skills.js';
import type { SkillTag } from './types.js';

// Every sentence below is copied from a real posting: evals/tagger/tune.json unless a comment names
// the board it came from in the 2026-11-28 bulk fetch.

const tag = (descriptionText: string, title = ''): SkillTag[] =>
  tagSkills({ title, locationText: null, descriptionText });

const names = (descriptionText: string, title = ''): string[] =>
  tag(descriptionText, title)
    .map((s) => s.name)
    .sort();

describe('tagSkills: the registry skills a posting names, quoted from it', () => {
  it('names every registry skill in a requirements line by its canonical name', () => {
    const line =
      '- You have extensive experience with Python, FastAPI, postgres, AWS, Docker, Kubernetes, Terraform';
    expect(tag(line)).toEqual([
      { name: 'python', evidence: 'Python' },
      { name: 'fastapi', evidence: 'FastAPI' },
      { name: 'postgresql', evidence: 'postgres' },
      { name: 'aws', evidence: 'AWS' },
      { name: 'docker', evidence: 'Docker' },
      { name: 'kubernetes', evidence: 'Kubernetes' },
      { name: 'terraform', evidence: 'Terraform' },
    ]);
  });

  it('reads the title too, quoting it as written', () => {
    expect(tag('', 'Software Engineer (.NET)')).toEqual([{ name: '.net', evidence: '.NET' }]);
  });

  it('gives each skill once, with its first quote', () => {
    const line = '- Experiencia con .NET Framework (4.7+) y .NET Core (6 o superior).';
    expect(tag(line)).toEqual([{ name: '.net', evidence: '.NET' }]);
  });

  it('every quote is the posting’s own words, so the longest real posting checks out word for word', () => {
    const tags = tagSkills(longest);
    expect(tags.length).toBeGreaterThan(10);
    for (const t of tags) {
      expect(longest.title + '\n' + longest.descriptionText).toContain(t.evidence);
    }
  });
});

describe('tagSkills: Go the language, not the verb', () => {
  it('finds Go in a list of languages', () => {
    expect(
      names(
        '- Hands-on coding experience in Go, Python, or other systems-level programming languages.',
      ),
    ).toEqual(['go', 'python']);
  });

  it('finds Go named alone in a title or after "in"', () => {
    expect(names('', 'Senior Backend Engineer (Go) (Incogni)')).toEqual(['go']);
    expect(
      names(
        '- Design, build, and evolve high-traffic, business-critical backend services (primarily in Go);',
      ),
    ).toEqual(['go']);
  });

  it('does not read go-to-market, go beyond or go-live as Go', () => {
    expect(
      names(
        'Our cutting-edge SaaS solutions empower revenue leaders globally to design smarter go-to-market strategies, maximize seller performance, and unlock untapped potential.',
      ),
    ).not.toContain('go');
    expect(
      names(
        'You will go beyond the software developer role, and will be called upon to identify opportunities yourself in the quantitative space to innovate through technology.',
      ),
    ).toEqual([]);
    expect(
      names(
        '- Lead the architecture for a single-tenant or VPC deployment option required by a Fortune 500 customer, from design to go-live.',
      ),
    ).toEqual([]);
  });

  it('does not read a capital "Go" that starts a sentence as Go', () => {
    // greenhouse/cleoindia, job 4663100005
    expect(
      names(
        'Perform structured root cause analysis Go beyond symptoms to identify true root causes',
      ),
    ).toEqual([]);
  });
});

describe('tagSkills: C, C++, C# and .NET', () => {
  it('finds C in a list of languages, and C and C++ in "C/C++"', () => {
    expect(
      names(
        '- You are skilled in one or more of C, Python, Go, Rust, Java, Ruby, PHP or JavaScript/TypeScript',
      ),
    ).toEqual(['c', 'go', 'java', 'javascript', 'php', 'python', 'ruby', 'rust', 'typescript']);
    expect(
      names(
        '- Minimum of 3 years of experience with modern scripting languages such as Python, Node.js, or SQL and/or popular programming languages such as Java, C#, or C/C++ in a professional capacity',
      ),
    ).toEqual(['c', 'c#', 'c++', 'java', 'node.js', 'python', 'sql']);
  });

  it('reads C++ as c++ alone, never also as c', () => {
    expect(
      names(
        '- Strong coding skills in Python, C++, or Rust. You build real tools and services, not only configuration.',
      ),
    ).toEqual(['c++', 'python', 'rust']);
  });

  it('splits C#.NET into c# and .net', () => {
    expect(
      names(
        '- Programming experience in Python, C#.NET, Go, Scala, Java, or similar object-oriented language',
      ),
    ).toEqual(['.net', 'c#', 'go', 'java', 'python', 'scala']);
  });

  it('does not read C-level, Objective-C or U.S.C. as C', () => {
    expect(
      names(
        '- Aisance relationnelle et communicationnelle, avec la capacité d’adresser tous niveaux d’interlocuteurs, y compris C-level, et de mener des conversations exigeantes.',
      ),
    ).toEqual([]);
    expect(
      names('- Strong experience in native iOS development using Swift and/or Objective-C'),
    ).toEqual(['ios', 'objective-c', 'swift']);
    expect(
      names(
        '(iii) Refugee under 8 U.S.C. § 1157, or (iv) Asylee under 8 U.S.C. § 1158, or be eligible to obtain the required authorizations from the U.S. Department of State.',
      ),
    ).toEqual([]);
  });
});

describe('tagSkills: R, Rust and Swift', () => {
  it('finds R in a list of analysis tools', () => {
    expect(
      names(
        '- Proficiency with scientific data-analysis tools such as Python, R, MATLAB, or a comparable platform',
      ),
    ).toEqual(['matlab', 'python', 'r']);
  });

  it('does not read R&D or D&R as R', () => {
    expect(
      names('We are looking for a talented Machine Learning Researcher to join our core R&D team.'),
    ).toEqual([]);
    expect(names('- Build security tooling to drive automation across D&R lifecycle')).toEqual([]);
  });

  it('finds Rust written in lower case when it sits in a list of languages', () => {
    expect(names('- Proficient programming skills in python, node.js, and/or rust.')).toEqual([
      'node.js',
      'python',
      'rust',
    ]);
  });

  it('finds Rust and Swift named alone with a capital', () => {
    expect(
      names(
        'In this role, you will write performant backend Rust code, collaborate closely with frontend engineers to develop new features',
      ),
    ).toEqual(['rust']);
    expect(
      names('- Develop, release, and maintain native iOS applications, primarily in Swift'),
    ).toEqual(['ios', 'swift']);
  });

  it('finds swift in lower case in brackets after iOS', () => {
    expect(names('- Language: iOS (swift) native')).toEqual(['ios', 'swift']);
  });

  it('does not read the word "swift" as Swift', () => {
    // greenhouse/abinbev, job 8617833002
    expect(
      names(
        '- Monitor spend in real time, detect anomalies early, and orchestrate swift cross-team action.',
      ),
    ).toEqual([]);
  });
});

describe('tagSkills: Spring, Express, React and Java', () => {
  it('finds Spring through Spring Boot', () => {
    expect(
      names('- Java and Spring Boot experience, including Spring Data and Spring Security.'),
    ).toEqual(['java', 'spring']);
  });

  it('does not read the season or a benefits provider as Spring', () => {
    expect(
      names(
        'We recruit interns year-round for Spring, Summer, and Fall 2027 opportunities. Each internship lasts 12–16 weeks and follows a full-time schedule.',
      ),
    ).toEqual([]);
    expect(
      names(
        'life insurance, access to a 401(k) retirement plan, ClassPass credits, personalized mental healthcare through Spring Health, and other discounts and perks.',
      ),
    ).toEqual([]);
  });

  it('finds Express and React in a stack list', () => {
    const found = names(
      '- Building and evolving products using a modern technology stack including TypeScript, React, Express, Node.js, Kubernetes and GitLab',
    );
    expect(found).toEqual(
      expect.arrayContaining(['express', 'kubernetes', 'node.js', 'react', 'typescript']),
    );
  });

  it('does not read the verbs express and react as Express and React', () => {
    expect(
      names(
        'we strive to create a work environment where every employee can be themselves and express their perspective – this enables us to deliver the most creative and innovative solutions',
      ),
    ).toEqual([]);
    expect(
      names(
        '- When you see a better way to do something — a pattern, an interaction, a page that should work differently — prototype it far enough that the team can react to a working example.',
      ),
    ).toEqual([]);
  });

  it('reads JavaScript as javascript, never also as java', () => {
    expect(names('- Knowledge of JavaScript/TypeScript (we use React, Node.js, Next.js)')).toEqual([
      'javascript',
      'next.js',
      'node.js',
      'react',
      'typescript',
    ]);
  });

  it('reads Node.js as node.js, never also as javascript', () => {
    const found = names(
      '- Familiarity with our stack: Java/Spring Boot, Node.js/TypeScript, Docker, Kubernetes on Azure AKS, GitLab CI/CD, Jenkins, MongoDB.',
    );
    expect(found).toEqual(
      expect.arrayContaining([
        'docker',
        'java',
        'jenkins',
        'kubernetes',
        'mongodb',
        'node.js',
        'spring',
        'typescript',
      ]),
    );
    expect(found).not.toContain('javascript');
  });

  it('finds AWS whatever words follow it in a list', () => {
    expect(
      names(
        '- Experience working on multi-tenant services on public cloud platforms like AWS, Azure, or GCP',
      ),
    ).toEqual(['aws', 'azure', 'gcp']);
  });
});

describe('tagSkills: fields, employers and plain words are not skills', () => {
  it('does not tag a field of work (embedded, computer vision, serverless) as a skill', () => {
    expect(names('', 'Senior Embedded Software Engineer (All Genders)')).toEqual([]);
    expect(
      names(
        'As the world enters an era of strategic competition, Anduril is committed to bringing cutting-edge autonomy, AI, computer vision, sensor fusion, and networking technology to the military in months, not years.',
      ),
    ).toEqual([]);
    const found = names(
      '- Deep knowledge of AWS serverless architectures (Lambda, Batch, ECS Fargate, Glue, Athena)',
    );
    expect(found).toContain('aws');
    expect(found).not.toContain('serverless');
  });

  it('does not tag the employer’s own name, introduced as "About X" or "At X,"', () => {
    expect(
      names(
        'About OpenAI\nOpenAI is an AI research and deployment company dedicated to ensuring that general-purpose artificial intelligence benefits all of humanity.',
      ),
    ).toEqual([]);
    expect(
      names(
        "About Vercel:\nVercel is the agentic infrastructure company, freeing people and agents to ship what's next.",
      ),
    ).toEqual([]);
    expect(
      names(
        'At Snowflake, we are powering the era of the agentic enterprise. To usher in this new era, we seek AI-native thinkers across every function who are energized by the opportunity to reinvent how they work.',
      ),
    ).toEqual([]);
  });

  it('does not tag a fund, a venture arm or a parent company that carries a skill’s name', () => {
    expect(
      names(
        'We’re backed by Oak HC/FT, Andreessen Horowitz (a16z), OpenAI Startup Fund, and Kleiner Perkins — and we’re just getting started.',
      ),
    ).toEqual([]);
    expect(
      names(
        "FanDuel Group is a subsidiary of Flutter Entertainment, the world's largest sports betting and gaming operator",
      ),
    ).toEqual([]);
  });

  it('does not read a clearance, a French word or a plain noun as a skill', () => {
    expect(names('- Active TS/SCI with ability to obtain a Polygraph Clearance')).toEqual([]);
    expect(
      names(
        "Accélérer les migrations et modernisations Cloud grâce à l'IA pour créer de la valeur au plus vite.",
      ),
    ).toEqual([]);
    expect(
      names('- Practical skills in cable harness assembly, soldering, and power-system wiring.'),
    ).toEqual([]);
  });
});

describe('tagSkills: tools added to the registry after the first tune run', () => {
  it('names AI coding tools, with Claude Code as one skill rather than also claude', () => {
    expect(
      names('- Use AI to code — Claude Code, Cursor, Copilot, or equivalent. This is how we work.'),
    ).toEqual(['claude code', 'cursor', 'github copilot']);
    expect(
      names(
        '- Comfortable working with (or learning to work with) AI-assisted tooling such as Claude, Github Co-Pilot or Cursor',
      ),
    ).toEqual(['claude', 'cursor', 'github copilot']);
  });

  it('reads Azure DevOps as azure devops alone, not also azure', () => {
    expect(
      names(
        '- Proficient in Azure Devops (Functions, Apps, etc), C#, React Framework and Microsoft SQL Server.',
      ),
    ).toEqual(['azure devops', 'c#', 'react', 'sql server']);
  });

  it('finds bus protocols in a list, CAN included', () => {
    expect(
      names(
        '- Experience with digital interfaces and protocols, such as CAN, SPI, I2C, UART, and Ethernet.',
      ),
    ).toEqual(['can bus', 'i2c', 'spi', 'uart']);
  });

  it('finds a skill with a Korean particle written straight after it', () => {
    expect(names('- LLM을 이용한 검증 업무 자동화 진행 경험')).toEqual(['llm']);
  });
});

describe('tagSkills: a name that is also a place, a season, a company or a word', () => {
  // Bulk sentences: greenhouse/arizonacommerceauthority 5490245008, affirm 8205833003,
  // laskoproducts 5192712007, 3cloud 8947944002, 2k 8010001003, arcboatcompany 5426750008,
  // levelworks 4997668101 and connectwise 4752766005.
  it('does not read the location, which names places, never skills', () => {
    expect(tagSkills({ title: '', locationText: 'Phoenix, AZ', descriptionText: '' })).toEqual([]);
  });

  it('does not read a city or a season after "in" as Phoenix or Spring', () => {
    expect(names('This is an in-person position based in Phoenix, AZ.')).toEqual([]);
    expect(
      names(
        'On track to graduate in Spring 2027 with a degree in Finance, Economics, or a related field',
      ),
    ).toEqual([]);
  });

  it('does not read a job title, a product name or a benefits provider as a skill', () => {
    expect(names('', 'Assembly Supervisor 1st Shift')).toEqual([]);
    expect(
      names(
        '• Databricks Unity Catalog to include metastores design and rollout, workspaces across',
      ),
    ).toEqual(['databricks']);
    expect(
      names(
        'wellness support; family planning support through Maven; commuter benefits; and reimbursements',
      ),
    ).toEqual([]);
    expect(names('What we offer Hourly wage: S3: $46/hr S4: $50/hr')).toEqual([]);
  });

  it('does not read the Dutch word "rust" (calm) as Rust', () => {
    expect(
      names('jouw organisatorische skills zorgen voor rust en structuur op drukke momenten.'),
    ).toEqual([]);
  });

  it('does not tag companies named as users of a product, nor that product named only as the employer’s', () => {
    expect(
      names(
        'Companies like OpenAI , Uber , Spotify , Instacart , Cruise , and many more, have Ray in their tech stacks to accelerate the progress of AI applications out into the real world.',
      ),
    ).toEqual([]);
  });

  it('finds Go in brackets after Golang', () => {
    expect(
      names(
        'Programming Languages: Advanced proficiency in Golang (Go) for writing highly concurrent, memory-efficient systems',
      ),
    ).toEqual(['go']);
  });
});

describe('tagSkills: word edges', () => {
  // Bulk sentence: greenhouse/addepar1.
  it('does not read a skill inside a longer word, a web address or a hyphenated name', () => {
    expect(names('- Solid GitOps experience (ArgoCD or similar).')).toEqual(['argo cd']);
    expect(names('https://github.com/provectus')).toEqual([]);
    expect(
      names(
        '- Must-Have: Proficiency in Databricks, Delta Lake, Python, PowerShell, MS SQL Server, and T-SQL.',
      ),
    ).toEqual(['databricks', 'delta lake', 'powershell', 'python', 'sql server']);
  });

  it('does not read "in R&D" as R, though "in" usually says a language follows', () => {
    expect(
      names(
        'covering developers, designers and product managers in R&D, sales specialists, and end customers.',
      ),
    ).toEqual([]);
  });

  it('finds a skill that starts or ends the field', () => {
    expect(tag('', 'Java Backend Engineer – AI')).toEqual([{ name: 'java', evidence: 'Java' }]);
    expect(tag('', 'Software Engineer - Next.js')).toEqual([
      { name: 'next.js', evidence: 'Next.js' },
    ]);
  });
});

describe('tagSkills: cue words do not rescue C-suite, Go-to-Market or a lettered clause', () => {
  // Bulk sentences: greenhouse/3cloud 8934954002, greenhouse/6sense 8275589,
  // greenhouse/coreweave 4696256006 and ashby/interface 1dae0dc4.
  it('does not read C-suite or Go-to-Market as C or Go after "with"', () => {
    expect(
      names(
        'Originate, qualify, and shape strategic opportunities with C-suite and senior data, AI, security, privacy, risk, compliance',
      ),
    ).toEqual([]);
    expect(
      names(
        'The Director will partner with Go-to-Market, Customer Success, Support, Finance, Legal and Partner Operations',
      ),
    ).toEqual([]);
  });

  it('does not read a lettered clause "(C)" as C', () => {
    expect(
      names(
        'without a required export authorization, or (C) eligible and reasonably likely to obtain the required export authorization',
      ),
    ).toEqual([]);
  });

  // Bulk sentences: greenhouse/heliosservicepartners25 5479021008 and greenhouse/levelaccess 8859581002.
  it('does not let a cue word rescue a name that a capitalised word carries on', () => {
    expect(
      names(
        'Helios HVAC/R Services LLC determines compensation based on the cost of labor across several factors',
      ),
    ).toEqual([]);
    expect(
      names(
        'Build and maintain Databricks metric views, the data dictionary and model documentation in Unity Catalog, so every certified metric has one definition used everywhere',
      ),
    ).toEqual(['databricks']);
  });

  it('finds aws written in lower case in a stack list', () => {
    const found = names(
      '- be comfortable with our stack (tsx, py, docker, llms, yolo, tesseract, postgresql, aws, react native ...)',
    );
    expect(found).toEqual(['aws', 'docker', 'llm', 'postgresql', 'react native']);
  });
});

describe('createSkillMatcher: the registry decides what is matched', () => {
  const line =
    '- You have extensive experience with Python, FastAPI, postgres, AWS, Docker, Kubernetes, Terraform';

  it('never names a retired skill', () => {
    const retired = SKILLS.map((s) => (s.name === 'docker' ? { ...s, retired: true } : s));
    const found = createSkillMatcher(retired)
      .tag({ title: '', locationText: null, descriptionText: line })
      .map((s) => s.name);
    expect(found).toContain('python');
    expect(found).not.toContain('docker');
  });

  it('refuses match rules for a skill the registry does not have', () => {
    const go = SKILLS.find((s) => s.name === 'go')!;
    expect(() => createSkillMatcher([go], { golang: { Golang: 'cased' } })).toThrow(
      'match rules name "golang", which is not in the registry',
    );
  });

  it('refuses a match rule that is not one of its skill’s spellings, or not a known rule', () => {
    const go = SKILLS.find((s) => s.name === 'go')!;
    expect(() => createSkillMatcher([go], { go: { Gopher: 'context' } })).toThrow(
      'match rule "Gopher" of "go" is not one of its spellings',
    );
    expect(() => createSkillMatcher([go], { go: { Go: 'sometimes' } })).toThrow(
      'match rule "Go" of "go" must be one of cased, context, list, never',
    );
  });
});

// Stryker's instrumented copy checks the active mutant on every statement, which makes any timing
// meaningless there; the plain unit run (`pnpm test:unit`) is where these limits are enforced.
const instrumented = '__stryker__' in globalThis;

/**
 * Milliseconds of CPU this process spent running `work`. CPU time, not wall time: parallel agents and
 * CI neighbours can stall this process for 100+ ms between two instructions, which is not the
 * tagger's cost.
 */
function cpuMs(work: () => unknown): number {
  const before = process.cpuUsage();
  work();
  const spent = process.cpuUsage(before);
  return (spent.user + spent.system) / 1000;
}

describe.skipIf(instrumented)(
  'tagSkills: speed (the daily fetch needs 500 postings a minute for the whole tagger)',
  () => {
    it('tags the longest tune posting in under 20 ms each time after warm-up', () => {
      for (let i = 0; i < 5; i++) tagSkills(longest);
      for (let i = 0; i < 20; i++) expect(cpuMs(() => tagSkills(longest))).toBeLessThan(20);
    });

    // No real posting is this long or this odd: these are built from real spellings to attack the
    // matcher (near-miss prefixes, long blank runs inside a several-word name, symbol runs).
    it.each([
      ['the longest real posting repeated', longest.descriptionText.repeat(13)],
      ['near-miss several-word prefixes', 'Amazon Web '.repeat(19_000)],
      [
        'a long blank run after a several-word prefix',
        'Amazon' + ' '.repeat(200_000) + 'Web Services',
      ],
      ['symbol runs around short names', 'C+C#C.C-C/'.repeat(20_000)],
      ['a long list of ambiguous names', 'Go, '.repeat(50_000)],
    ])('a 200 KB description of %s takes under 200 ms', (_, text) => {
      expect(text.length).toBeGreaterThanOrEqual(200_000);
      tagSkills({ title: '', locationText: null, descriptionText: text.slice(0, 1000) });
      const spent = cpuMs(() =>
        tagSkills({ title: '', locationText: null, descriptionText: text }),
      );
      expect(spent).toBeLessThan(200);
    });
  },
);
