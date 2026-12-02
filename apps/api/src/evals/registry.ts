import { dedupKey } from '../modules/catalog/domain/dedup/dedup-key.js';
import { tagPosting } from '../modules/catalog/domain/tagger/tag-posting.js';
import type { DedupKeyFn, Tagger } from './contracts.js';

/**
 * The code each eval scores. The tagger's fields start as not_stated and are filled in by the taggers.
 * (It sits in apps/api/src rather than the root evals/ folder so the api's typecheck covers it.)
 */
export interface EvalRegistry {
  tagger?: Tagger;
  dedupKey?: DedupKeyFn;
}

export const registry: EvalRegistry = {
  tagger: (p) =>
    tagPosting({
      title: p.title,
      locationText: p.locationText,
      descriptionText: p.descriptionText,
    }),
  // Eval postings carry the board slug, not a display name; the slug stands in for the company.
  dedupKey: (p) => dedupKey({ company: p.board, title: p.title, locationText: p.locationText }),
};
