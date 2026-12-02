import type { Tagged } from '../taxonomy.js';
import {
  BUILD_SIGNAL,
  DESCRIPTION_RULES,
  PRESALES_SIGNAL,
  type RoleValue,
  SECURITY_CODE_SIGNAL,
  SOFTWARE_SIGNAL,
  SOFTWARE_SIGNALS_NEEDED,
  SOFTWARE_TITLE,
  TITLE_RULES,
} from './role-rules.js';
import type { TaggerInput } from './types.js';

/**
 * Role: one of the 14 developer categories, or not_developer, never not_stated (evals/LABELLING.md).
 * The title decides first (TITLE_RULES, first match wins); the description is read only for a generic
 * title, a pre-sales title (decision 1) or a security title (decision 3). The evidence is always words
 * found in the posting.
 */
export function tagRole(input: TaggerInput): Tagged<RoleValue> {
  const { title, descriptionText: text } = input;
  for (const rule of TITLE_RULES) {
    const hit = rule.pattern.exec(title);
    if (!hit || (rule.also && !rule.also.test(title)) || rule.unless?.test(title)) continue;
    const words = hit[0];
    switch (rule.verdict) {
      case 'presales':
        return presales(words, text);
      case 'security':
        return security(words, text);
      case 'generic':
        return fromDescription(words, title, text);
      default:
        return tagged(rule.verdict, words);
    }
  }
  return tagged('not_developer', title);
}

const tagged = (value: RoleValue, evidence: string): Tagged<RoleValue> => ({ value, evidence });

/** Decision 1: selling (demos, discovery, quota) is not_developer; building for customers is solutions_fde. */
function presales(titleWords: string, text: string): Tagged<RoleValue> {
  const sells = PRESALES_SIGNAL.exec(text);
  if (sells) return tagged('not_developer', sells[0]);
  const builds = BUILD_SIGNAL.exec(text);
  return builds ? tagged('solutions_fde', builds[0]) : tagged('not_developer', titleWords);
}

/** Decision 3: a security engineer who writes code, scripts or detections is security; administration is not. */
function security(titleWords: string, text: string): Tagged<RoleValue> {
  return SECURITY_CODE_SIGNAL.test(text)
    ? tagged('security', titleWords)
    : tagged('not_developer', titleWords);
}

/** A generic title: the description names the specialty, else it is a general software engineer. */
function fromDescription(titleWords: string, title: string, text: string): Tagged<RoleValue> {
  if (!SOFTWARE_TITLE.test(title) && !aboutSoftware(text)) {
    return tagged('not_developer', titleWords);
  }
  for (const rule of DESCRIPTION_RULES) {
    const hit = rule.pattern.exec(text);
    if (hit) return tagged(rule.role, hit[0]);
  }
  return tagged('software_engineer', titleWords);
}

/** At least two different software words in the description ("Python" alone is a lab engineer's tool too). */
function aboutSoftware(text: string): boolean {
  const words = new Set<string>();
  for (const [word] of text.matchAll(SOFTWARE_SIGNAL)) {
    words.add(word.toLowerCase());
    if (words.size >= SOFTWARE_SIGNALS_NEEDED) return true;
  }
  return false;
}
