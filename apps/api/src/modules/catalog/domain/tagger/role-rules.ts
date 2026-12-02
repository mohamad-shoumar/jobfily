import type { NOT_DEVELOPER, Role } from '../taxonomy.js';

/**
 * The word lists the role tagger reads (evals/LABELLING.md, role section and decisions 1-3), kept in one
 * place, each saying why it exists. Every pattern is a plain alternation with at most a bounded gap, so a
 * long title or description can never make one backtrack for long.
 */

export type RoleValue = Role | typeof NOT_DEVELOPER;

/**
 * What a title rule decides:
 * - a role, or not_developer;
 * - `presales`: a solutions or sales title, settled by decision 1 from the description;
 * - `security`: a security title, settled by decision 3 from the description;
 * - `generic`: a developer title with no specialty, so the description decides ("title first").
 */
export type TitleVerdict = RoleValue | 'presales' | 'security' | 'generic';

export interface TitleRule {
  verdict: TitleVerdict;
  /** Its match is the evidence. */
  pattern: RegExp;
  /** When set, the title must also contain this ("mobile" counts only next to "engineer"). */
  also?: RegExp;
  /** When set, the rule is skipped if the title contains this ("Avionics Software Engineer" is software). */
  unless?: RegExp;
}

/** A job noun that says the person builds something. */
const BUILDER = /\b(?:engineer|engineering|developer|programmer)\b/i;

/** Words that make a title about software even when it also names another discipline ("Data Engineer, Clinical"). */
const SOFTWARE_WORD =
  /\b(?:software|firmware|embedded|developer|programmer|data engineer|data scientist|backend|back-end|frontend|front-end|full stack|full-stack|machine learning|ai engineer)\b/i;

/** The order matters: first match wins. Traps first, then specialties, then generic titles. */
export const TITLE_RULES: readonly TitleRule[] = [
  // engineering and science disciplines that are not software, even next to "engineer", "scientist" or "test"
  {
    verdict: 'not_developer',
    pattern:
      /\b(?:mechanical|civil|electrical|electronic|electronics|chemical|metallurgical|structural|hvac|acoustic|power (?:electronics|systems)|hardware|physical (?:infrastructure|security|design)|manufacturing|industrial|process engineer|controls engineer|mining|petroleum|nuclear|geotechnical|environmental|biomedical|optical|rf|avionics|payload|cfd|silicon|photonic|photonics|mechatronic|mechatronics|asic|pcb|analog|technician|transportation|veterinary|veterinarian|clinical|chemistry|medicinal|in-vivo|biology|biological|biologist)\b/i,
    unless: SOFTWARE_WORD,
  },
  // business functions, even when the title names a software team ("Legal Director, ... Software Development Engineering")
  {
    verdict: 'not_developer',
    pattern:
      /\b(?:legal|counsel|commercial|recruiter|recruiting|hr|human resources|business partner|business analyst|gtm|go-to-market|revops|sales ops|trader|trainer|annotator|chief of staff|product manager|program manager|project manager|product owner|developer relations|developer advocate|technical marketing|customer success|account (?:executive|manager)|business development|sales (?:representative|executive|manager|director|associate|development)|(?:content|curriculum|course|instructional|business|property|case) developer)\b/i,
  },
  // engineer titles that run networks, support or serve customers in the field, sell (and the teams that do), or check manufacturing quality
  {
    verdict: 'not_developer',
    pattern:
      /\b(?:network engineer|network security engineer|network infrastructure engineer|application engineer|applications engineer|support (?:engineer|team lead|lead|specialist|analyst)|field engineer|service engineer|(?:solutions|sales|presales|pre-sales|support|network|customer) engineering|quality systems|product quality|it support|help desk|helpdesk)\b/i,
  },
  // IT (written in capitals) runs the company's own systems: "Head of IT Engineering", "Senior Infrastructure Engineer, IT"
  {
    verdict: 'not_developer',
    pattern: /\bIT\b/,
  },
  // a plain "systems engineer" writes requirements or runs IT systems; software, distributed, build and data systems engineers are kept
  {
    verdict: 'not_developer',
    pattern: /(?<!software |distributed |embedded |build |data )\bsystems (?:L\d )?engineer\b/i,
  },
  // forward deployed engineers build for customers (before AI or infrastructure words in the same title)
  {
    verdict: 'solutions_fde',
    pattern: /\bforward[- ]deployed\b[^,(|]{0,40}\b(?:engineer|developer)\b/i,
  },
  // decision 1: pre-sales titles are solutions_fde only when the description says the person builds
  {
    verdict: 'presales',
    pattern:
      /\b(?:solution|solutions|sales|customer|presales|pre-sales) (?:engineer|architect|specialist|consultant)\b/i,
  },
  // decision 3: a security engineer is security when they write code, else not_developer; a security analyst or operations manager falls through to not_developer
  {
    verdict: 'security',
    pattern:
      /\b(?:security|threat detection|appsec|cybersecurity|cyber security|infosec|penetration|pentester|pentesting|red team|malware|vulnerability|exploit)\b/i,
    also: /\b(?:engineer|engineering|developer|researcher|architect|tester)\b/i,
  },
  // titles that say engineering manager on their own
  {
    verdict: 'engineering_manager',
    pattern:
      /\b(?:(?:engineering|software|devops|developer) (?:manager|director)|engineering team lead|tech lead manager|cto|chief technology officer)\b/i,
  },
  // a manager, director or head of an engineering group manages engineers (product, program and project managers do not)
  {
    verdict: 'engineering_manager',
    pattern: /\b(?<!product |program |project )(?:manager|director|head|vp|svp|vice president)\b/i,
    also: /\b(?:engineering|software|developer|developers|tooling|devex|machine learning)\b/i,
  },
  // test and QA titles, before mobile or embedded words in the same title ("Embedded Software Test Engineer")
  {
    verdict: 'qa_test',
    pattern:
      /\b(?:qa|sdet|quality assurance (?:engineer|analyst|automation|tester)|software quality|test automation|engineer in test|test engineer|tester|testing engineer)\b/i,
  },
  // decision 2: research titles train or study models
  {
    verdict: 'ml_researcher',
    pattern: /\b(?:research engineer|research scientist|(?:ai|ml|machine learning) researcher)\b/i,
  },
  // full stack, before frontend or backend words in the same title ("Full-Stack Engineer (Frontend Leaning)")
  {
    verdict: 'full_stack',
    pattern: /\b(?:full-stack|full stack|fullstack)\b/i,
  },
  // mobile platforms, only next to an engineer word ("Brand Specialist - Mobile, AL" is a city)
  {
    verdict: 'mobile',
    pattern: /\b(?:ios|android|react native|flutter|mobile)\b/i,
    also: BUILDER,
  },
  // frontend titles
  {
    verdict: 'frontend',
    pattern: /\b(?:frontend|front-end|front end|ui engineer|ui developer|next\.js)\b/i,
  },
  // backend titles ("서버 개발자" is Korean for server developer)
  {
    verdict: 'backend',
    pattern:
      /\b(?:backend|back-end|back end|server-side|server engineer|server developer)\b|서버 개발자/i,
  },
  // software that runs on devices
  {
    verdict: 'embedded',
    pattern: /\b(?:embedded|firmware|fpga)\b/i,
  },
  // decision 2: building with models in products, ML engineers and applied scientists included
  {
    verdict: 'ai_engineer',
    pattern:
      /\b(?:applied scientist|(?:ai|ml|machine learning|generative ai|genai|gen ai|llm|nlp|computer vision|deep learning)\b[^,(|]{0,30}?\b(?:engineer|developer|scientist)|engineer(?:, | - | – )(?:applied ai|ai|ml|machine learning))\b/i,
  },
  // "Applied AI" names a team; it counts with a builder word ("Member of Technical Staff, Applied AI"), not on a director
  {
    verdict: 'ai_engineer',
    pattern: /\bapplied ai\b/i,
    also: /\b(?:engineer|engineering|developer|scientist|member of technical staff)\b/i,
  },
  // data engineering and data science
  {
    verdict: 'data',
    pattern:
      /\b(?:data (?:engineer\w*|scientist|science|developer|architect)|analytics engineer|analytics engineering|business intelligence|databricks|bi developer|power bi|etl)\b/i,
  },
  // infrastructure, platform and reliability titles
  {
    verdict: 'devops_platform_sre',
    pattern:
      /\b(?:devops|site reliability|sre|observability|platform engineer|infrastructure engineer|release engineer|reliability engineer|cloud engineer)\b|\bengineer(?:, | - | – )(?:infrastructure|devops)\b/i,
  },
  // a named software specialty that is not one of the categories
  {
    verdict: 'software_engineer',
    pattern: /\b(?:game|gameplay) (?:engineer|developer|programmer)\b/i,
  },
  // a developer named by a general-purpose language (".NET/C# Developer") states no specialty
  {
    verdict: 'software_engineer',
    pattern:
      /(?:\.net\/c#|\.net|\bc#|\bjava|\bpython|\bc\+\+|\bgolang|\bruby|\bphp|\bscala|\brust)(?: developer| software developer)\b/i,
  },
  // a developer title with no specialty: the description decides
  {
    verdict: 'generic',
    pattern:
      /\b(?:software engineer|software engineering|software developer|software development|member of technical staff|product engineer|developer|developers|développeur|développeuse|engineer|engineers|software|architect|researcher|team lead|tech lead|technical lead)\b|개발자/i,
  },
];

/** A generic title that names software work itself, so the description need not prove it. */
export const SOFTWARE_TITLE =
  /\b(?:software engineer|software engineering|software developer|software development|developer|developers|développeur|développeuse|member of technical staff|product engineer)\b|개발자/i;

/**
 * For a bare title ("Engineer IV", "Researcher", "Team Lead"): words that say the job builds software. It
 * takes two different ones, because one language name is not enough: lab and hardware engineers "analyse
 * data with Python".
 */
export const SOFTWARE_SIGNAL =
  /\b(?:software engineer|software engineering|software engineers|software developer|software developers|software development|programming|codebase|source code|write code|kubernetes|microservice|microservices|python|java|typescript|javascript|golang|rust|api|apis|ci\/cd)\b|\bc\+\+/gi;
export const SOFTWARE_SIGNALS_NEEDED = 2;

/** Decision 1: the description says the person sells (demos, discovery, quota) rather than builds. */
export const PRESALES_SIGNAL =
  /\b(?:presales|pre-sales|account executive|account executives|sales (?:team|engineer|engineers|process|cycle|engagement|engagements|experience|organization|organisation|execution|strategy|plays|quota|target|targets)|quota)\b/i;

/** Decision 1: the description says the person builds or writes code for customers. */
export const BUILD_SIGNAL =
  /\b(?:build, and ship|build and ship|build and maintain|write code|writing code|production code|hands-on coding|build integrations|build scalable integrations|implement end-to-end|implementing end-to-end)\b/i;

/**
 * Decision 3: the security person writes code, scripts, detections or infrastructure as code, or secures
 * software itself (application and product security). Plain "automation" is left out: tool administrators
 * "automate" too.
 */
export const SECURITY_CODE_SIGNAL =
  /\bc\+\+|\b(?:python|golang|rust|java|typescript|javascript|powershell|bash|script|scripts|scripting|programming|coding|write code|secure code|detections|detection engineering|software development|application security|product security|secure software|threat model|threat models|threat modeling|threat modelling|secure-by-design|secure by design|infrastructure-as-code|infrastructure as code|infraestrutura como código|iac|terraform)\b/i;

export interface DescriptionRule {
  role: RoleValue;
  pattern: RegExp;
}

/** For a generic title: the first rule whose words the description uses decides; none means software_engineer. */
export const DESCRIPTION_RULES: readonly DescriptionRule[] = [
  // the job manages engineers, whatever the title
  {
    role: 'engineering_manager',
    pattern:
      /\b(?:manages a team of engineers|manage a team of engineers|line-managing|line managing|line manager|line management)\b/i,
  },
  // the work spans the stack
  {
    role: 'full_stack',
    pattern:
      /\b(?:full-stack|full stack|fullstack|entire stack|across the stack|front\/back|frontend and backend|front-end and back-end|front end and back end)\b/i,
  },
  // backend work
  {
    role: 'backend',
    pattern:
      /\b(?:backend|back-end|back end|server-side|server side|microservice|microservices|microservicios)\b/i,
  },
  // frontend work
  {
    role: 'frontend',
    pattern: /\b(?:frontend|front-end|front end)\b/i,
  },
  // infrastructure work, before AI words that many postings mention in passing
  {
    role: 'devops_platform_sre',
    pattern: /\b(?:kubernetes|terraform|site reliability)\b/i,
  },
  // building with models
  {
    role: 'ai_engineer',
    pattern:
      /\b(?:llm|llms|large language model|large language models|generative ai|ai agent|ai agents|agentic|agents)\b/i,
  },
  // data engineering
  {
    role: 'data',
    pattern:
      /\b(?:data pipeline|data pipelines|data engineering|analytics cloud|data warehouse|data warehousing)\b/i,
  },
];
