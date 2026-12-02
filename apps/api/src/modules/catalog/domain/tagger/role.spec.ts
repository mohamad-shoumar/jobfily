import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NOT_DEVELOPER, ROLES } from '../taxonomy.js';
import { tagRole } from './role.js';
import type { TaggerInput } from './types.js';

/**
 * Every title and description line below is copied from a real posting: the labelled tune split
 * (evals/tagger/tune.json) unless a comment names the raw board file it came from. Descriptions are
 * trimmed to the lines that matter.
 */
const posting = (title: string, descriptionText = ''): TaggerInput => ({
  title,
  locationText: null,
  descriptionText,
});

/** The role and the check that its evidence is the posting's own words. */
function roleOf(input: TaggerInput): string {
  const tag = tagRole(input);
  expect(tag.evidence).toBeTruthy();
  expect(`${input.title}\n${input.descriptionText}`).toContain(tag.evidence);
  return String(tag.value);
}

describe('tagRole: the title decides first', () => {
  it.each([
    ['Senior Backend Engineer (Go) (Incogni)', 'backend'],
    ['Java Backend Engineer – AI', 'backend'],
    ['서버 개발자 (생산성) (Server Developer)', 'backend'],
    ['Senior Software Engineer II (Frontend) - Search Core', 'frontend'],
    ['UI Developer', 'frontend'],
    ['Software Engineer - Next.js', 'frontend'],
    ['Tech Lead – Frontend Platform Team', 'frontend'],
    ['Senior Frontend Platform Engineer, Design Systems', 'frontend'],
    ['Full-Stack Engineer (Frontend Leaning)', 'full_stack'],
    ['Staff Software Engineer, Fullstack (Card Experiences)', 'full_stack'],
    ['Senior iOS Engineer', 'mobile'],
    ['Staff / Senior Staff Software Engineer, Mobile', 'mobile'],
    ['📱 App Infrastructure (React Native) Engineer', 'mobile'],
    ['Sr. Software Developer - Android Apps', 'mobile'],
    ['Staff Machine Learning Engineer, Radar', 'ai_engineer'],
    ['AI/ML Engineer', 'ai_engineer'],
    ['Member of Technical Staff, Applied AI', 'ai_engineer'],
    ['Lead Engineer - AI Studio', 'ai_engineer'],
    ['Generative AI Developer – Microsoft Azure AI Stack', 'ai_engineer'],
    ['AI Software Developer', 'ai_engineer'],
    // Raw board file 2026-11-28-bulk/raw/greenhouse/foresitelabs.json.gz
    ['Software Engineer, AI Agents', 'ai_engineer'],
    ['Senior Robotics AI Engineer', 'ai_engineer'],
    ['Research Scientist (LLM Architectures)', 'ml_researcher'],
    ['AI Research Engineer - Datadog AI Research', 'ml_researcher'],
    ['Machine Learning Researcher', 'ml_researcher'],
    ['Applied Scientist / Research Engineer — Data Quality & Evaluation', 'ml_researcher'],
    ['Software Engineer, II - Data Engineering', 'data'],
    ['Senior Azure Databricks Engineer', 'data'],
    ['Lead Analytics Engineer - Data Modeling & Quality', 'data'],
    ['Cloud Data Architect - Relocation to Athens, Greece', 'data'],
    ['Staff Data Scientist - Fraud Strategy', 'data'],
    ['Lead Site Reliability Engineer', 'devops_platform_sre'],
    ['Software Engineer, Infrastructure', 'devops_platform_sre'],
    ['Release Engineer', 'devops_platform_sre'],
    ['Senior Observability Engineer', 'devops_platform_sre'],
    ['Software Engineer, DevOps', 'devops_platform_sre'],
    ['(Senior/Staff) Platform Engineer', 'devops_platform_sre'],
    ['Horizon: Infrastructure Engineer (Senior)', 'devops_platform_sre'],
    ['Senior SDET - Open Data Platform (ODP)', 'qa_test'],
    ['2027 Internship - Embedded Software Test Engineer', 'qa_test'],
    ['Lead Mobile QA Automation Engineer', 'qa_test'],
    ['QA Tester - KLPTK', 'qa_test'],
    ['Software Engineer - Test Automation', 'qa_test'],
    ['SW Test Engineer (편의)', 'qa_test'],
    ['Integration and Test Engineer', 'qa_test'],
    ['Senior Firmware Engineer, Research', 'embedded'],
    ['FPGA Engineering Intern (Summer 2027)', 'embedded'],
    ['Principal Embedded Software Engineer', 'embedded'],
    ['Forward Deployed Engineer', 'solutions_fde'],
    ['Senior Forward Deployed AI Engineer (Сlaude, AWS)', 'solutions_fde'],
    ['Forward Deployed Infrastructure Engineer, New Grad - UK Government', 'solutions_fde'],
    ['Manager, Software Engineering', 'engineering_manager'],
    ['Engineering Manager - Travel FX App', 'engineering_manager'],
    ['Director of Engineering', 'engineering_manager'],
    ['CTO (Chief Technology Officer)', 'engineering_manager'],
    ['Quantum Software Manager', 'engineering_manager'],
    ['Head of Developer Experience (DevEx)', 'engineering_manager'],
    ['SVP - Data Engineering, Data Science & Analytics', 'engineering_manager'],
    ['Software Engineering Manager - Test Platform', 'engineering_manager'],
    ['Manager, Support Tooling and Infrastructure', 'engineering_manager'],
    ['Senior Gameplay Engineer', 'software_engineer'],
    ['Senior .NET/C# Developer', 'software_engineer'],
    ['Intermediate .NET/C# developer- WORK', 'software_engineer'],
    ['Développeur(se) logiciel .NET/.NET Software Developer', 'software_engineer'],
  ])('%s is %s, whatever the description says', (title, role) => {
    expect(roleOf(posting(title))).toBe(role);
  });

  it('a specialty in the title wins over the description', () => {
    const text =
      "- Comfort dipping into a Rust backend when a feature calls for it, so a feature never waits on someone else's queue";
    expect(roleOf(posting('Senior Software Engineer (Frontend)', text))).toBe('frontend');
  });
});

describe('tagRole: traps are not_developer', () => {
  it.each([
    // Raw board file 2026-11-28-workable/raw/workable/heartstrings-pet-hospice-in-home-euthanasiaand-aftercare.json.gz
    ['Full & Part-Time Mobile Veterinarian - Nashville, TN'],
    ['Brand Specialist - Mobile, AL'],
    ['Emergency Credentialed Veterinary Technician (Relief) - Omaha, NE'],
    ['Mechanical Engineer, Fluid Systems'],
    ['Civil Engineer - Land Development'],
    ['Principal Electrical Engineer'],
    ['Power Electronics Engineer'],
    ['HVAC Commercial Mechanical Engineer (Mid-Level)'],
    ['Hardware Test Engineer'],
    ['Legal Director, Hardware Engineering, Procurement, Software Development Engineering'],
    ['Commercial Head of DevOps'],
    ['[Contract]GTM Recruiter'],
    // Raw board file 2026-11-28-bulk/raw/greenhouse/accela.json.gz
    ['Account Executive'],
    // Raw board file 2026-11-28-bulk/raw/ashby/elevenlabs.json.gz
    ['IT Support Engineer'],
    ['Senior Systems L3 Engineer - M365'],
    ['Staff Systems Engineer, Air Vehicle Software'],
    ['Network Infrastructure Engineer'],
    ['Robotics Support Engineer (Austin)'],
    ['Applications Engineer'],
    ['Quality Systems Engineer'],
    ['Manager, Product Quality Engineering - Bolt'],
    ['Senior Manager, Physical Infrastructure Engineering'],
    ['Clinical AI Researcher'],
    ['Research Scientist II/Senior Research Scientist, Medicinal Chemistry'],
    ['Member of Platform Science (Research Scientist, In-vivo)'],
    ['Sales Associate'],
    ['Registered Nurse'],
    ['SVP, AI Transformation'],
    ['Director, Water Infrastructure Strategy'],
    ['ISSB Technical Staff'],
    ['Senior Client Strategy Manager, Enterprise Tech'],
    // The rest come from 2026-11-28-bulk/raw/greenhouse: brewer-veterinary-clinic, axle, interstellarlab, silvus, amca, aevexaerospace, aec, mesh.
    ['Associate Veterinarian'],
    ['Biological Scientist'],
    ['Senior Electronic Engineer'],
    ['Electronics Design Engineer'],
    ['Technical Recruiter'],
    ['Network Engineer'],
    ['Application Engineer'],
    ['Director of Sales Ops'],
  ])('%s', (title) => {
    expect(roleOf(posting(title))).toBe(NOT_DEVELOPER);
  });

  it('a software discipline word saves a title that also names another discipline', () => {
    // Raw board file 2026-11-28-bulk/raw/greenhouse/questdefensesystemssolutionsinc.json.gz
    expect(
      roleOf(posting('Embedded Software Engineer - Multicore Platforms and Avionics Networking')),
    ).toBe('embedded');
  });
});

describe('tagRole: leaks found on fresh board files (2026-11-28-bulk/raw), not in the tune set', () => {
  it.each([
    ['Product Manager (Applied AI)', 'greenhouse/housecall'],
    ['Applied AI Transformation Director DACH (m/f/d)', 'greenhouse/roboyo'],
    ['Embedded Product Manager', 'ashby/eagle'],
    ['Chief Of Staff to the CTO', 'ashby/spotdraft'],
    ['Developer Relations', 'ashby/tenexlabs'],
    ['Technical Marketing Engineer', 'ashby/delos-data'],
    ['Manager, Solutions Engineering', 'ashby/omni'],
    ['Head of IT Engineering', 'ashby/eagle'],
    ['Senior Infrastructure Engineer, IT', 'ashby/supercell'],
    ['Senior Mechatronics Engineer', 'greenhouse/outrider'],
    ['Principal PIC (Photonic Integrated Circuit) Design Engineer', 'ashby/voyant-photonics'],
    [
      'AI Trainer - Software Engineering (Remote, Full-Time) [MV001]',
      'lever/smart-working-solutions',
    ],
    ['Security Systems Field and Service Engineer', 'greenhouse/digisecuritysystems'],
  ])('%s (%s) is not_developer', (title) => {
    expect(roleOf(posting(title))).toBe(NOT_DEVELOPER);
  });

  it.each([
    ['Software Engineer in Test', 'ashby/Swoop', 'qa_test'],
    ['(Senior) Software Development Engineer in Test', 'lever/Gogolook', 'qa_test'],
    ['Director, Machine Learning', 'greenhouse/narvar', 'engineering_manager'],
    ['Engineering Team Lead', 'lever/mable', 'engineering_manager'],
    ['Tech Lead Manager, Consumer Engagement', 'greenhouse/nichecom', 'engineering_manager'],
    ['Senior Clinical Data Scientist', 'ashby/Unlearn', 'data'],
  ])('%s (%s) is %s', (title, _source, role) => {
    expect(roleOf(posting(title))).toBe(role);
  });

  it('a vulnerability researcher who scripts in C/C++ and Python is security (greenhouse/twosixtechnologies)', () => {
    const text =
      'Experience developing, debugging, and scripting in C/C++ and Python within Linux command-line environments, with a strong emphasis on low-level programming, memory management, and system interaction for reverse engineering and vulnerability research';
    expect(roleOf(posting('Vulnerability Researcher', text))).toBe('security');
  });

  it('a malware research engineer is security, not ml_researcher (greenhouse/pointwild)', () => {
    const text =
      'Reverse engineer Mach-O binaries, malicious installers (PKG, DMG), and scripts to identify spyware, backdoors, loaders, and adware behaviors';
    expect(roleOf(posting('Malware Research Engineer - Mac', text))).toBe('security');
  });

  it('a title that only says "Software" reads the description (greenhouse/ruggedrobotics)', () => {
    const text =
      'Comfortable with development on hardware systems including ROS, Python, C++ and familiar with common coding practices including revision control and CI/CM';
    expect(roleOf(posting('Robotic Software Intern/Co-op (Spring or Summer 2027)', text))).toBe(
      'software_engineer',
    );
  });
});

describe('tagRole: decision 1, pre-sales titles', () => {
  it('a Sales Engineer who leads sales engagements is not_developer', () => {
    const text =
      'In this role, you’ll partner closely with our Enterprise Sales team and channel partners to lead technical sales engagements, demonstrate the value of Orca’s cloud security platform, and help customers solve complex cloud security challenges.';
    expect(roleOf(posting('Sales Engineer', text))).toBe(NOT_DEVELOPER);
  });

  it('a Solutions Engineer who supports Account Executives is not_developer', () => {
    const text =
      'We partner with our Account Executives by removing technical and business-related obstacles in front of a sale, advocating for customer interests to relevant internal teams, and creating compelling technical content.';
    expect(roleOf(posting('Solutions Engineer, Enterprise, EMEA', text))).toBe(NOT_DEVELOPER);
  });

  it('a Solutions Engineer who builds and maintains systems is solutions_fde', () => {
    const text =
      "This is a high-ownership role that blends product engineering, integrations work, and hands-on client problem-solving. You'll build and maintain the systems that connect Mia to dealership platforms";
    expect(roleOf(posting('Senior Solutions Engineer', text))).toBe('solutions_fde');
  });

  it('selling wins over words that only sound like building ("Build and maintain trusted relationships")', () => {
    const text =
      'We are looking for passionate technologists to join our Pre-Sales organization to ensure that our growth is grounded and guided by strong technical alignment with our platform, our partner ecosystem, and the needs of our customers.\n- Build and maintain trusted relationships with partner architects, engineers, and technical leaders, reinforcing how MongoDB adds value within the broader ecosystem.';
    expect(tagRole(posting('Senior Solutions Architect', text))).toEqual({
      value: NOT_DEVELOPER,
      evidence: 'Pre-Sales',
    });
  });

  it('a Solutions Architect that neither sells nor builds in so many words is not_developer', () => {
    const text =
      'Beyond system design and roadmap definition, the GSA acts as a consultative advisor to customer leadership: reviewing environment and performance data, mapping current-state architecture, recommending a go-forward design as new tools and systems are adopted';
    expect(roleOf(posting('Senior Global Solutions Architect', text))).toBe(NOT_DEVELOPER);
  });
});

describe('tagRole: decision 3, security titles', () => {
  it('a security engineer who manages firewalls and VPNs is not_developer', () => {
    const text = '- Manage Firewall. NAC, Proxy, Mail gateways, VPN and more.';
    expect(roleOf(posting('Information Security Engineer', text))).toBe(NOT_DEVELOPER);
  });

  it('"automation" alone is not writing code (tool administrators automate too)', () => {
    const text =
      '- Experience with security automation and orchestration (SOAR) to streamline alert triage and remediation workflows. Experience using AI for automation is a plus.';
    expect(roleOf(posting('Security Engineering Manager', text))).toBe(NOT_DEVELOPER);
  });

  it('a security engineer who writes Python integrations is security', () => {
    const text =
      '- Develop production-quality Python and API integrations across threat intelligence, SOAR, vulnerability management, detection, and other security platforms.';
    expect(roleOf(posting('Senior Security Engineer - CTI', text))).toBe('security');
  });

  it('a cloud security engineer who writes infrastructure as code is security', () => {
    const text =
      '- Define and drive cloud infrastructure security standards: baseline configurations, infrastructure-as-code security, and key and secrets management.';
    expect(roleOf(posting('Senior Cloud Security Engineer', text))).toBe('security');
  });

  it('a security title with no engineer word (an analyst) is not_developer', () => {
    // Raw board file 2026-11-28-bulk/raw/ashby/apex-technology-inc.json.gz
    expect(roleOf(posting('Security Operations Center Analyst (Top Secret Clearance)'))).toBe(
      NOT_DEVELOPER,
    );
  });
});

describe('tagRole: a generic title reads the description', () => {
  it.each([
    [
      'Software Engineer',
      'You’ll work across the entire stack, from architecture and backend services to the database and front end, with the autonomy to bring your technical decisions to life.',
      'full_stack',
    ],
    [
      'Software Engineer, Ads Serving',
      "We're looking for high-slope backend engineers who want to help rebuild and transform the X Ads Platform using SpaceXSI's infrastructure and AI stack.",
      'backend',
    ],
    [
      'Intermediate Software Developer - Vpay',
      '- Create/update backend services on AWS infrastructure (Gateway API, Lambdas, ALB, ECS/EKS) using javascript/python and relevant frameworks',
      'backend',
    ],
    [
      // Raw board file 2026-11-28-bulk/raw/greenhouse/gwkinvestmentmanagementllc.json.gz
      'Application Developer',
      'Create and maintain front-end solutions using HTML, CSS, and JavaScript.',
      'frontend',
    ],
    [
      'Team Lead',
      '- Leads and manages a team of engineers to deliver high-quality and thoroughly tested solutions that follow our coding standards and organizational practices\n- Able to review code and program in multiple languages, including but not limited to Scala, Haskell, Java, Go, and Daml\n- Fluent using Git and GitHub source code management tools',
      'engineering_manager',
    ],
    [
      'Researcher',
      "We're looking for a Researcher who thrives on exploring the technical frontier and translating complex insights into real-world impact. This is a hands-on role, combining deep research with prototyping and cross-team collaboration, with the goal of driving innovation in Kubernetes internals, cloud infrastructure, and performance optimization.\n- Hands-on coding experience in Go, Python, or other systems-level programming languages.",
      'devops_platform_sre',
    ],
    [
      'Member of Technical Staff',
      "Eragon is an Applied AI lab building an AI platform that powers proactive agents for sovereign enterprises. We're working on memory, model routing, continual learning, and product experience that make agents useful, reliable, and governable in real-world settings.",
      'ai_engineer',
    ],
    [
      'Développeur(euse) JavaScript expérimenté(e)',
      'Concevoir des solutions complètes front/back déployées sur Google Cloud,',
      'full_stack',
    ],
    [
      'SAC Developer (5548)',
      'SMX is seeking a motivated and experienced SAP Analytics Cloud (SAC) Developer to join our innovative Solutions team.',
      'data',
    ],
  ])('%s, described as %s, is %s', (title, text, role) => {
    expect(roleOf(posting(title, text))).toBe(role);
  });

  it('with no specialty in the description it is software_engineer, quoting the title', () => {
    const text =
      '- Housing : We simplify how renters tour apartments, sign leases, submit maintenance requests, and stay connected with their property team—bringing everything they need for their home into one place.';
    expect(tagRole(posting('Senior Software Engineer', text))).toEqual({
      value: 'software_engineer',
      evidence: 'Software Engineer',
    });
  });

  it('the evidence is the description words that decided it', () => {
    const text =
      "We're looking for high-slope backend engineers who want to help rebuild and transform the X Ads Platform using SpaceXSI's infrastructure and AI stack.";
    expect(tagRole(posting('Software Engineer, Ads Serving', text))).toEqual({
      value: 'backend',
      evidence: 'backend',
    });
  });

  it('a bare "Engineer" title whose description only names Python (a lab tool) is not_developer', () => {
    const text =
      '- Modeler skilled in data analysis and reduction with Python or MATLAB; record of leading experimental programs, peer-reviewed publications preferred.';
    expect(roleOf(posting('Engineer IV - Special Projects', text))).toBe(NOT_DEVELOPER);
  });

  it('a bare title whose description names one software word only is not_developer', () => {
    const text =
      "We're looking for a Researcher who thrives on exploring the technical frontier and translating complex insights into real-world impact. This is a hands-on role, combining deep research with prototyping and cross-team collaboration, with the goal of driving innovation in Kubernetes internals, cloud infrastructure, and performance optimization.";
    expect(roleOf(posting('Researcher', text))).toBe(NOT_DEVELOPER);
  });

  it('"Distributed Systems Engineer" is a software title, not a plain systems engineer', () => {
    // Raw board file 2026-11-28-bulk/raw/greenhouse/ritual.json.gz
    const text =
      'Deep expertise in Go and/or Rust, with a track record of building production-grade distributed systems\nProficiency with infrastructure orchestration tools like Kubernetes';
    expect(roleOf(posting('Distributed Systems Engineer', text))).toBe('devops_platform_sre');
  });

  it('a building architect is not_developer', () => {
    const text =
      'We are a multi-disciplinary practice of architects, interior designers, urban designers and planners, structural, mechanical and electrical engineers.';
    expect(roleOf(posting('Senior Architect', text))).toBe(NOT_DEVELOPER);
  });
});

/** evals/tagger/tune.json in the nearest folder above this file that has it (Stryker runs from a copy deeper down). */
function tuneFile(): string {
  for (
    let dir = dirname(fileURLToPath(import.meta.url));
    dir !== dirname(dir);
    dir = dirname(dir)
  ) {
    const file = join(dir, 'evals', 'tagger', 'tune.json');
    if (existsSync(file)) return file;
  }
  throw new Error('evals/tagger/tune.json not found above this spec');
}

describe('tagRole on every labelled posting', () => {
  const labels = JSON.parse(readFileSync(tuneFile(), 'utf8')) as { input: TaggerInput }[];
  const allowed: readonly string[] = [...ROLES, NOT_DEVELOPER];

  it('never answers not_stated and always quotes the title or the description', () => {
    for (const { input } of labels) {
      const tag = tagRole(input);
      expect(allowed).toContain(tag.value);
      expect(`${input.title}\n${input.descriptionText}`).toContain(tag.evidence);
    }
  });
});

describe('tagRole on long input (ReDoS guard)', () => {
  // A real line repeated to 200 KB: no rule matches it, so every pattern scans all of it.
  const line =
    '- Housing : We simplify how renters tour apartments, sign leases, submit maintenance requests, and stay connected with their property team—bringing everything they need for their home into one place.\n';
  const long = line.repeat(Math.ceil(200_000 / line.length));

  it.each([
    'Senior Software Engineer',
    'Engineer IV - Special Projects',
    'Senior Global Solutions Architect',
    'Information Security Engineer',
  ])('a 200 KB description under %s is tagged in under 100 ms', (title) => {
    const started = performance.now();
    tagRole(posting(title, long));
    expect(performance.now() - started).toBeLessThan(100);
  });

  it('a 200 KB title of repeated manager words is tagged in under 100 ms', () => {
    const started = performance.now();
    tagRole(posting('Manager, '.repeat(22_000), long));
    expect(performance.now() - started).toBeLessThan(100);
  });
});
