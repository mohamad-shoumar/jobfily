import { plainWords } from './questions.js';

/**
 * The kinds of question application forms ask, whatever their words: "Why are you looking for a new
 * role?" and "What's making you leave your current job?" are one category. A shared table maps each
 * question seen on a real form to one of these (or to none); it is filled offline by a model, and read
 * at fill time with no model (docs/data-model.md, question_categories).
 *
 * This list is data. A category can be added or taken off here alone: code decides only by the reuse
 * rule, the subject and the expiry below, never by a category's id, and a stored id that is no longer
 * listed reads as no category.
 */

/**
 * profile: answered from the user's profile facts, for the job's country (the profile rules decide).
 * reuse: an answer the user saved for one wording may answer another wording of the same category,
 * when it names no company. never: about one job or one company, or a consent: never reused.
 */
export const REUSE_RULES = ['profile', 'reuse', 'never'] as const;
export type ReuseRule = (typeof REUSE_RULES)[number];

export interface QuestionCategory {
  id: string;
  reuse: ReuseRule;
  /** What the questions ask, in plain words: the classifier reads it. */
  description: string;
  /** Wordings of it, written for this list (never copied from an eval's labelled set). */
  examples: readonly string[];
  /**
   * When questions of it name one thing (a tool, a language) and an answer holds for that thing
   * only: what the subject is. Reuse then needs the same subject too.
   */
  subject?: string;
  /** An answer older than this many months is not reused: it has changed since. */
  expiresAfterMonths?: number;
  /**
   * Any answer to one of its wordings answers every other (with the same subject), so autofill may
   * put a saved answer in a wording it has not seen. Without it a saved answer is only offered to the
   * user's assistant as a draft: "describe one frontend project" and "describe an AI system you
   * built" are one category, and two answers.
   */
  sameAnswer?: true;
}

/** What the classifier says when a question fits no category, or it cannot tell. */
export const UNKNOWN_CATEGORY = 'unknown';

export const QUESTION_CATEGORIES: readonly QuestionCategory[] = [
  // Answered from the profile.
  {
    id: 'name',
    reuse: 'profile',
    description: "The applicant's name: first, last, middle, full, legal or preferred name.",
    examples: ['Given name', 'Legal surname', 'What name would you like us to call you?'],
  },
  {
    id: 'email',
    reuse: 'profile',
    description: "The applicant's email address.",
    examples: ['E-mail address', 'Your contact email', 'Best email to reach you'],
  },
  {
    id: 'phone',
    reuse: 'profile',
    description: "The applicant's phone or mobile number.",
    examples: ['Mobile number', 'Telephone', 'Best number to reach you on'],
  },
  {
    id: 'home_location',
    reuse: 'profile',
    description:
      'Where the applicant lives now: city, country, region, street address, postal code or time zone.',
    examples: ['Which city do you live in?', 'Country of residence', 'What time zone are you in?'],
  },
  {
    id: 'links',
    reuse: 'profile',
    description:
      "A link to the applicant's profile or work online: LinkedIn, GitHub, a portfolio, a personal website or blog.",
    examples: ['LinkedIn profile URL', 'GitHub username or link', 'Personal website or portfolio'],
  },
  {
    id: 'resume',
    reuse: 'profile',
    description: "The applicant's CV or résumé, as a file or pasted text.",
    examples: ['Attach your CV', 'Upload your résumé (PDF)', 'Paste your resume here'],
  },
  {
    id: 'current_job',
    reuse: 'profile',
    description: "The applicant's current or most recent employer or job title.",
    examples: ['Current employer', 'What is your present job title?', 'Most recent company'],
  },
  {
    id: 'education',
    reuse: 'profile',
    description:
      "The applicant's schooling: university, degree, field of study, graduation year, highest level of education, grades.",
    examples: [
      'Highest degree obtained',
      'Which university did you attend?',
      'Major / field of study',
    ],
  },
  {
    id: 'work_authorization',
    reuse: 'profile',
    description:
      'Whether the applicant may legally work in a country now: right to work, work permit, work visa held.',
    examples: [
      'Are you legally allowed to work in Germany?',
      'Do you have the right to work in Ireland?',
      'Do you hold a valid work permit for Canada?',
    ],
  },
  {
    id: 'visa_sponsorship',
    reuse: 'profile',
    description:
      'Whether the applicant needs an employer to sponsor a visa or work permit, now or later, or to transfer one.',
    examples: [
      'Will you need us to sponsor a work visa, now or later?',
      'Would you require visa sponsorship to take this job?',
      'Do you need an H-1B transfer?',
    ],
  },
  {
    id: 'citizenship',
    reuse: 'profile',
    description:
      'The applicant’s nationality, citizenship or residency status (a citizen, a permanent resident).',
    examples: [
      'What is your nationality?',
      'Are you a citizen or permanent resident?',
      'Citizenship(s)',
    ],
  },
  {
    id: 'relocation',
    reuse: 'profile',
    description: 'Whether the applicant would move to another city or country for the job.',
    examples: [
      'Are you open to relocating?',
      'Would you move to Lisbon for this job?',
      'Willing to relocate?',
    ],
  },
  {
    id: 'onsite',
    reuse: 'profile',
    description:
      'Whether the applicant can work on site or hybrid from an office, come in on set days, or commute to it.',
    examples: [
      'Can you work from the office three days a week?',
      'Are you able to commute to our office?',
      'Are you comfortable with a fully on-site schedule?',
    ],
  },
  {
    id: 'travel',
    reuse: 'profile',
    description: 'Whether, or how much, the applicant can travel for work.',
    examples: [
      'Are you willing to travel for work?',
      'Can you travel up to a quarter of the time?',
      'How much business travel can you take on?',
    ],
  },
  {
    id: 'salary_expectation',
    reuse: 'profile',
    description:
      'The pay the applicant wants or expects: salary, rate or total compensation asked for.',
    examples: [
      'What are your salary expectations?',
      'Desired yearly compensation (EUR)',
      'What hourly rate are you looking for?',
    ],
  },
  {
    id: 'current_salary',
    reuse: 'profile',
    description:
      'The pay the applicant gets now: current salary, rate, total compensation or benefits.',
    examples: ['What is your current base salary?', 'Present total compensation', 'Current CTC'],
  },
  {
    id: 'notice_start',
    reuse: 'profile',
    description: 'The applicant’s notice period, or when they could start.',
    examples: [
      'How long is your notice period?',
      'When would you be able to start?',
      'Earliest possible start date',
    ],
  },
  {
    id: 'age',
    reuse: 'profile',
    description: 'Whether the applicant is over a minimum age, or their age or date of birth.',
    examples: ['Are you 18 or older?', 'Date of birth', 'Are you of legal working age?'],
  },
  {
    id: 'security_clearance',
    reuse: 'profile',
    description: 'A government security clearance the applicant holds, or could get.',
    examples: [
      'Do you hold an active security clearance?',
      'Would you be eligible for a government clearance?',
      'What level of clearance do you have?',
    ],
  },
  {
    id: 'accommodations',
    reuse: 'profile',
    description:
      'Adjustments or accommodations the applicant needs during the hiring process (not whether they have a disability).',
    examples: [
      'Do you need any adjustments for your interviews?',
      'Is there anything we can do to make the process more accessible to you?',
      'Do you require accommodations during the hiring process?',
    ],
  },
  {
    id: 'contractor_ok',
    reuse: 'profile',
    description:
      'Whether the applicant accepts being engaged as a contractor, freelancer or through an employer of record instead of employed.',
    examples: [
      'Are you open to working as a contractor?',
      'Would you be fine being hired through an employer of record?',
      'Can you invoice as a freelancer?',
    ],
  },
  {
    id: 'gender_identity',
    reuse: 'profile',
    description: 'Voluntary questions on gender, gender identity, pronouns or being transgender.',
    examples: ['What is your gender?', 'Your pronouns', 'Do you identify as trans?'],
  },
  {
    id: 'sexual_orientation',
    reuse: 'profile',
    description: 'Voluntary questions on sexual orientation, or identifying as LGBTQ+.',
    examples: [
      'How would you describe your sexual orientation?',
      'Do you identify as LGBTQ+?',
      'Sexual orientation (optional)',
    ],
  },
  {
    id: 'ethnicity',
    reuse: 'profile',
    description: 'Voluntary questions on race, ethnicity or being Hispanic or Latino.',
    examples: [
      'Race / ethnicity',
      'Are you Hispanic or Latino?',
      'Which ethnic group best describes you?',
    ],
  },
  {
    id: 'disability',
    reuse: 'profile',
    description:
      'Voluntary questions on having a disability, a long-term health condition or being neurodivergent.',
    examples: [
      'Do you have a disability?',
      'Do you consider yourself neurodivergent?',
      'Disability status (voluntary)',
    ],
  },
  {
    id: 'veteran',
    reuse: 'profile',
    description: 'Voluntary questions on military service or protected veteran status.',
    examples: [
      'Veteran status',
      'Are you a protected veteran?',
      'Have you served in the armed forces?',
    ],
  },
  {
    id: 'other_identity',
    reuse: 'profile',
    description:
      'Other voluntary diversity questions: religion, marital status, caring for others, social background, first in the family at university.',
    examples: [
      'Religion or belief',
      'What is your marital status?',
      'Were you the first in your family to go to university?',
    ],
  },

  // A saved answer may answer another wording, when it names no company.
  {
    id: 'why_leaving',
    reuse: 'reuse',
    sameAnswer: true,
    description:
      'Why the applicant is leaving, or left, their current or last job, or is looking for a new one.',
    examples: [
      'What is prompting you to look for a new job?',
      'Why did you leave your last position?',
      'Reason for wanting to change jobs',
    ],
  },
  {
    id: 'about_yourself',
    reuse: 'reuse',
    sameAnswer: true,
    description: 'The applicant introduces themselves: a short bio, a summary of their background.',
    examples: [
      'Tell us a bit about yourself',
      'Short professional summary',
      'Introduce yourself in a few sentences',
    ],
  },
  {
    id: 'career_goals',
    reuse: 'reuse',
    description:
      'What the applicant wants next in their career, in general (not in this job): goals, the kind of work or team they look for.',
    examples: [
      'What are you looking for in your next job?',
      'Where do you see yourself in five years?',
      'What kind of work do you want to do next?',
    ],
  },
  {
    id: 'project_story',
    reuse: 'reuse',
    description:
      'Describe a project, product or system the applicant built or worked on, or the technical work they did.',
    examples: [
      'Describe a technical project you are proud of',
      'Walk us through a system you designed',
      'Tell us about something complex you have built',
    ],
  },
  {
    id: 'achievement',
    reuse: 'reuse',
    description: "The applicant's proudest achievement, or biggest impact, at work.",
    examples: [
      'What is your greatest professional accomplishment?',
      'What achievement are you proudest of?',
      'Describe the biggest impact you had in your last job',
    ],
  },
  {
    id: 'challenge_story',
    reuse: 'reuse',
    description:
      'A time the applicant faced a hard problem, a conflict, a mistake or a failure, and what they did or learned.',
    examples: [
      'Tell us about a time you failed',
      'Describe a disagreement with a colleague and how you settled it',
      'What is the hardest bug you have fixed?',
    ],
  },
  {
    id: 'ai_use',
    reuse: 'reuse',
    description: 'How the applicant uses AI tools, LLMs or coding assistants in their work.',
    examples: [
      'How do you use AI tools in your daily work?',
      'Which AI coding assistants do you use?',
      'Describe how generative AI has changed the way you work',
    ],
  },
  {
    id: 'tool_experience',
    reuse: 'reuse',
    sameAnswer: true,
    description:
      'Whether, or how, the applicant has worked with one named technology, tool, programming language, method or domain (not how many years).',
    examples: [
      'Do you have experience with Kubernetes?',
      'Have you worked with React Native?',
      'Describe your experience with PostgreSQL',
    ],
    subject: 'the technology, tool, language, method or domain named, in a word or two',
  },
  {
    id: 'years_experience',
    reuse: 'reuse',
    sameAnswer: true,
    description:
      'How many years of experience the applicant has, in their work overall or in one named area or tool.',
    examples: [
      'How many years of professional software development experience do you have?',
      'Years of experience with Go',
      'How long have you worked with AWS?',
    ],
    subject:
      'the area or tool the years are of, in a word or two; "software engineering" for work as a developer overall',
    expiresAfterMonths: 6,
  },
  {
    id: 'language_level',
    reuse: 'reuse',
    sameAnswer: true,
    description: 'How well the applicant speaks, reads or writes a human language.',
    examples: [
      'What is your level of English?',
      'Do you speak German fluently?',
      'French proficiency',
    ],
    subject:
      'the language, such as "english"; "all" when the question asks for every language they speak',
  },
  {
    id: 'management_experience',
    reuse: 'reuse',
    description: 'Whether, or how, the applicant has led or managed people or teams.',
    examples: [
      'Have you managed a team before?',
      'How many direct reports have you had?',
      'Describe your experience leading engineers',
    ],
  },
  {
    id: 'work_style',
    reuse: 'reuse',
    description:
      "The applicant's strengths, weaknesses, values, what motivates them, or how they like to work.",
    examples: [
      'What are your greatest strengths?',
      'What motivates you at work?',
      'Describe your ideal working environment',
    ],
  },
  {
    id: 'hobbies',
    reuse: 'reuse',
    sameAnswer: true,
    description: 'What the applicant does outside work: hobbies, interests, a fun fact.',
    examples: [
      'What are your hobbies?',
      'What do you do in your spare time?',
      'Tell us a fun fact about you',
    ],
  },

  // About this job or this company, or a consent: never reused.
  {
    id: 'why_company',
    reuse: 'never',
    description:
      'Why the applicant wants this job, this company or this team, what interests them in it, or what they know about it.',
    examples: [
      'Why do you want to work here?',
      'What draws you to this role?',
      'What do you know about our product?',
    ],
  },
  {
    id: 'how_heard',
    reuse: 'never',
    description: 'How or where the applicant found out about this job or company.',
    examples: [
      'How did you find out about this opening?',
      'Where did you see this job advertised?',
      'Source of application',
    ],
  },
  {
    id: 'referral',
    reuse: 'never',
    description:
      'Whether someone referred the applicant, who, or whether they know or are related to people at the company.',
    examples: [
      'Were you referred by an employee?',
      'Do you know anyone who works here?',
      'Name of the person who referred you',
    ],
  },
  {
    id: 'previous_application',
    reuse: 'never',
    description:
      'Whether the applicant applied to, interviewed with or worked for this company before.',
    examples: [
      'Have you applied to us before?',
      'Have you previously been employed by us?',
      'Did you interview with us in the past year?',
    ],
  },
  {
    id: 'cover_letter',
    reuse: 'never',
    description:
      'A cover or motivation letter, or a note to the hiring team, as a file or as text.',
    examples: [
      'Motivation letter',
      'Upload a cover letter',
      'Write a short note to the hiring manager',
    ],
  },
  {
    id: 'consent',
    reuse: 'never',
    description:
      'A consent, agreement or acknowledgement: privacy notice, keeping data, terms, a statement that the answers are true, a signature, marketing messages.',
    examples: [
      'I have read and accept the privacy notice',
      'I confirm the information I gave is accurate',
      'May we keep your details for future openings?',
    ],
  },
  {
    id: 'job_requirement',
    reuse: 'never',
    description:
      "Whether the applicant meets or accepts one condition of this job as the posting states it: a must-have stated as a sentence, the hours or shifts, the contract's length, the company's line of business.",
    examples: [
      'This job needs 5+ years with Rust. Do you meet that?',
      'Are you happy to work night shifts?',
      'This is a six-month fixed-term contract. Does that work for you?',
    ],
  },
  {
    id: 'legal_history',
    reuse: 'never',
    description:
      "The applicant's legal or background matters: a criminal record, a non-compete, a conflict of interest, a background check, ties to a government.",
    examples: [
      'Have you ever been convicted of a criminal offence?',
      'Are you bound by a non-compete agreement?',
      'Do you have any conflict of interest we should know about?',
    ],
  },
  {
    id: 'follow_up',
    reuse: 'never',
    description:
      'A box that only makes sense with the question before it: "if yes, explain", "please specify", "other".',
    examples: ['If yes, please explain', 'If other, please specify', 'Please give details'],
  },
  {
    id: 'anything_else',
    reuse: 'never',
    description: 'An open box for anything else the applicant wants to add.',
    examples: [
      'Is there anything else you would like us to know?',
      'Additional information',
      'Comments',
    ],
  },
  {
    id: 'other_file',
    reuse: 'never',
    description:
      'Another document than the CV or a cover letter: a photo, a transcript, a certificate, a writing sample.',
    examples: ['Upload a photo', 'Attach your transcript', 'Other documents'],
  },
  {
    id: 'task_answer',
    reuse: 'never',
    description:
      'An exercise or test for this job: a puzzle, a coding or case question, a link to a finished take-home task, an action to take elsewhere.',
    examples: [
      'What is 7 times 8?',
      'Write a function that reverses a string',
      'Link to your finished take-home assignment',
    ],
  },
];

const BY_ID = new Map(QUESTION_CATEGORIES.map((category) => [category.id, category]));

/** The category with this id; null for "unknown", and for an id no longer on the list. */
export const categoryOf = (id: string): QuestionCategory | null => BY_ID.get(id) ?? null;

/** A subject by its words alone, so "Python" and "python " are one; null when it has none. */
export function subjectOf(subject: string | null | undefined): string | null {
  const words = plainWords(subject ?? '');
  return words === '' ? null : words;
}

export const sameSubject = (a: string | null | undefined, b: string | null | undefined) =>
  subjectOf(a) === subjectOf(b);
