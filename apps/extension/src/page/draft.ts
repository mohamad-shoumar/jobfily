import { plainWords } from '@jobfily/shared';
import type { Field } from '../form/types';

/**
 * Questions left for the user that ask for writing, which their own Claude can draft through Joblify's
 * MCP tools (get_form_questions, save_job_answers); the next Autofill fills what it saved.
 */

const PROSE =
  /^(?:why|describe|explain|tell (?:us|me) about|what (?:motivates|excites|interests|attracts|drives) you|how would you|what would you|give an example|share an? )|\bin your own words\b|\b(?:cover|motivation) letter\b/;

/** Whether a question asks for a few sentences: a box for long text, or a "Why ...?". */
export function isWritten(question: string, kind: Field['kind']): boolean {
  if (kind === 'long_text') return true;
  return kind === 'text' && PROSE.test(plainWords(question));
}

/** What to ask Claude for: "Draft my answers to iwoca's application form in Joblify". */
export function draftRequest(company: string): string {
  const name = company.trim();
  const whose = name === '' ? 'this' : `${name}${name.endsWith('s') ? "'" : "'s"}`;
  return `Draft my answers to ${whose} application form in Joblify`;
}
