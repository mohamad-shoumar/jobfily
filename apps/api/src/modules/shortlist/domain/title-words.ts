import type { Role } from '../../catalog/domain/taxonomy.js';

/**
 * A title's words, as `jobs.title_words` holds them. Migration 0008 computes that column in the
 * database with the same three steps, and a test compares the two on every real tune title:
 * 1. ASCII letters are lower-cased (a letter outside ASCII is a separator, so no locale's case rules
 *    can make the database and this code disagree);
 * 2. "back end", "front-end" and "full stack" become one word, as boards also write them;
 * 3. the text is split on anything but a-z, 0-9, + and #, so "C++" and "C#" stay whole.
 * A word may repeat; the order is the title's.
 */
export function titleWords(title: string): string[] {
  return title
    .replace(/[A-Z]/g, (c) => c.toLowerCase())
    .replace(JOINED, '$1$2')
    .split(SEPARATORS)
    .filter((word) => word !== '');
}

/** Equal to the pattern in migration 0008 (POSIX classes there, the same ASCII sets here). */
const JOINED = /(?<![a-z0-9+#])(back|front|full)[^a-z0-9+#]*(end|stack)(?![a-z0-9+#])/g;
const SEPARATORS = /[^a-z0-9+#]+/;

/**
 * The title words each role ranks by: a job whose title names your role's own words comes before
 * one that does not, among jobs with as many of your skills. Each is a single title word.
 */
export const ROLE_TITLE_WORDS: Readonly<Record<Role, readonly string[]>> = {
  software_engineer: ['software'],
  backend: ['backend', 'server'],
  frontend: ['frontend', 'ui', 'web'],
  full_stack: ['fullstack'],
  mobile: ['mobile', 'ios', 'android'],
  ai_engineer: ['ai', 'llm', 'ml'],
  ml_researcher: ['ml', 'research', 'researcher', 'scientist'],
  data: ['data', 'analytics'],
  devops_platform_sre: ['devops', 'platform', 'sre', 'reliability', 'infrastructure', 'cloud'],
  security: ['security'],
  qa_test: ['qa', 'test', 'quality', 'automation'],
  embedded: ['embedded', 'firmware'],
  solutions_fde: ['solutions', 'forward', 'deployed'],
  engineering_manager: ['manager', 'engineering'],
};

/**
 * The words a shortlist sends with its query, each once: the chosen roles' words, then the words of
 * your skills' names ("Go Engineer" ranks first for a Go developer). Their weights (rarer words
 * count more) come from `title_word_weights`.
 */
export function wantedTitleWords(roles: readonly Role[], skills: readonly string[]): string[] {
  const words = [...roles.flatMap((role) => ROLE_TITLE_WORDS[role]), ...skills.flatMap(titleWords)];
  return [...new Set(words)];
}
