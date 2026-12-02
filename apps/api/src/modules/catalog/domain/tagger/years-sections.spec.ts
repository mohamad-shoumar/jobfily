import { describe, expect, it } from 'vitest';
import { preferredLines } from './years-sections.js';

// Each case is a run of consecutive lines from one real posting in evals/tagger/tune.json (id in the comment).
describe('preferredLines', () => {
  it('lines under a "Nice to Have" heading are preferred until a Title Case heading starts a new section', () => {
    // ashby:beamery:09782106-a132-437d-b771-d8e3443b9d17
    const lines = [
      'Nice to Have',
      '- Experience with explainable or conversational recommendations.',
      '- Experience in HR Tech, talent acquisition or workforce data.',
      'What We Offer',
      "- The chance to own core AI models that are used by some of the world's most forward-thinking organisations.",
    ];
    expect(preferredLines(lines)).toEqual([true, true, true, false, false]);
  });

  it('a heading ending in a colon starts a new section even in lower case', () => {
    // ashby:surfshark:9515358b-ae48-498e-b38b-2ee0525e3d22
    const lines = [
      'Bonus points if you:',
      '- Leveraged hands-on production experience with Go;',
      "Here's the deal:",
      '- Growth and learning opportunities: time dedicated to learning, conferences, online learning platforms, and books for your professional development;',
    ];
    expect(preferredLines(lines)).toEqual([true, true, false, false]);
  });

  it('short lower-case joining words do not stop a Title Case heading: "Compensation and Benefits"', () => {
    // ashby:revin:727eba47-7587-4b70-8526-30dd76cdf834
    const lines = [
      'Nice To Have',
      '- Experience with Python or PostgreSQL.',
      'Compensation and Benefits',
    ];
    expect(preferredLines(lines)).toEqual([true, true, false]);
  });

  it('an ALL CAPS heading starts a new section', () => {
    // greenhouse:sphinxdefense:5294849008
    const lines = [
      'Nice to have:',
      '- Prior experience working in space, satellite communications, or building ground systems.',
      'LOCATION',
      'This hybrid role requires a regular presence in Colorado Springs, CO.',
    ];
    expect(preferredLines(lines)).toEqual([true, true, false, false]);
  });

  it('short item lines with no bullet do not end the preferred section', () => {
    // lever:ciandt:13a2a540-1e69-45bf-9ff7-46100468b287
    const lines = [
      'Nice to Have:',
      'Experience with streaming data platforms (Kafka, Kinesis)',
      'Experience with REST APIs',
      'Experience with AI/ML pipeline development and MLOps',
    ];
    expect(preferredLines(lines)).toEqual([true, true, true, true]);
  });

  it.each([
    // [id, heading]
    ['greenhouse:scopely:5250466008', 'Bonus Points...'],
    ['greenhouse:zscaler:5208421007', 'What Will Make You Stand Out (Preferred Qualifications)'],
    [
      'ashby:etched:38d0fd18-2ac1-4825-8182-5d235b266ea3',
      'Strong candidates may also have experience with (Nice-to-have qualifications)',
    ],
    ['greenhouse:toshibaglobalcommercesolutions:5249450007', 'Highly Preferred:'],
    ['ashby:footprint:3122af29-ce88-467b-a5fd-643bf84952e0', 'Nice-to-Have'],
    ['lever:echtra:eb34ceda-3258-41d7-87be-b219f204586b', 'Pluses:'],
  ])('%s: "%s" is a preferred heading', (_id, heading) => {
    expect(preferredLines([heading])).toEqual([true]);
  });

  it('a list item that names a preferred thing is not a heading', () => {
    // greenhouse:canonical:2925180
    const lines = [
      '- Experience with Linux (Debian or Ubuntu preferred)',
      '- Excellent interpersonal skills, curiosity, flexibility, and accountability',
    ];
    expect(preferredLines(lines)).toEqual([false, false]);
  });

  it('a long line that mentions a bonus or a "Preferred Partner" is prose, not a heading', () => {
    // lever:provectus:b64e8c1a-d82f-4cef-9579-d726b565f8d8
    const lines = [
      'Full-time · Base $180,000–$250,000 + bonus, OTE up to $300,000, No Visa sponsorship',
      'We’re a Preferred Partner in Anthropic’s Claude Partner Network and an AWS Premier Tier Services Partner: the newest models, real budgets, and',
    ];
    expect(preferredLines(lines)).toEqual([false, false]);
  });

  it('a short sentence that ends in a full stop is not a heading, even with "preferred" in it', () => {
    // 2026-11-28 bulk fetch, lever/pphp, Human Resources Recruiter (Generalist)
    const lines = [
      'Experience, Education and Skills Required',
      'Associate or Bachelor’s degree preferred.',
      'One to two years’ experience in Human Resources Management.',
    ];
    expect(preferredLines(lines)).toEqual([false, false, false]);
  });

  it('a list item with no space after its bullet is still a list item', () => {
    // 2026-11-28 bulk fetch, lever/trailappliances, Delivery Assistant - Delta (1126)
    const lines = [
      'Compensation:',
      '•Starting at $ 22.00 per hour + $1.83 Bonus',
      '•You must have at least 3 years of experience in delivering appliances or similar goods, as well as experience in customer service',
    ];
    expect(preferredLines(lines)).toEqual([false, false, false]);
  });

  it('a pay line that names a bonus is not a "Bonus" heading', () => {
    // 2026-11-28 bulk fetch, greenhouse/carvana, 2nd Shift Automotive Technician – $8,000 Bonus
    const lines = [
      'Pay Range: $20.00 - $31.00 hourly',
      'Sign-On Bonus of up to $8,000 based on level of experience',
      'Schedule: Monday through Thursday (4 day work week)',
      'We’re looking for automotive mechanics with a minimum of 3 years of professional automotive repair experience to join us at Carvana - the fastest-growing used automotive retailer in U.S. history and one of the four fastest companies to make the Fortune 500.',
    ];
    expect(preferredLines(lines)).toEqual([false, false, false, false]);
  });

  it('"Desired" is the main list when there is no requirements heading', () => {
    // greenhouse:calahealth:6176096004
    const lines = [
      'Specific Responsibilities:',
      'Desired Skills and Experience',
      '- 5+ years developing embedded firmware, including low-power and small-footprint designs.',
      'Nice to Have',
    ];
    expect(preferredLines(lines)).toEqual([false, false, false, true]);
  });

  it('"Desired" is the preferred list when a requirements heading exists', () => {
    // lever:redhorsecorp:85c14fbc-7a7a-41e9-915f-692c8857a31b
    const lines = [
      'Required Experience/Clearance',
      '- 10 years of experience as a Data Scientist, Data Engineer, or Developer',
      'Desired Experience',
      '- 8 years of experience applying cutting-edge data mining, machine learning, and predictive analytics techniques',
    ];
    expect(preferredLines(lines)).toEqual([false, false, true, true]);
  });

  it('"Preferred Qualifications" is not itself a requirements heading that makes "Desired" preferred', () => {
    // greenhouse:calahealth:6176096004 lines, with ashby:polygon-labs' "Preferred Qualifications" heading
    // after them (no real posting has both a "Desired" main list and a later preferred heading of this name).
    const lines = [
      'Desired Skills and Experience',
      '- 5+ years developing embedded firmware, including low-power and small-footprint designs.',
      'Preferred Qualifications',
    ];
    expect(preferredLines(lines)).toEqual([false, false, true]);
  });
});
