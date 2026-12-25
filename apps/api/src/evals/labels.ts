import { QUESTION_KINDS } from '@jobfily/shared';
import { z } from 'zod';
import {
  ARRANGEMENTS,
  ATS,
  LEVELS,
  NOT_DEVELOPER,
  NOT_STATED,
  ROLES,
} from '../modules/catalog/domain/taxonomy.js';

/**
 * Label file formats for the evals in docs/evals.md. Written before any tagger code, read by the
 * eval runner. Tune sets live in evals/<name>/tune.json (committed); hidden sets
 * live outside the repo in $JOBFILY_HIDDEN_EVALS_DIR/<name>/hidden.json and are never read by whoever
 * writes the code under test.
 */
const evidence = z.string().min(1).nullable();
function tag<T extends z.ZodType>(value: T) {
  return z
    .object({ value: z.union([value, z.literal(NOT_STATED)]), evidence })
    .refine(
      (t: { value?: unknown; evidence: string | null }) =>
        (t.value === NOT_STATED) === (t.evidence === null),
      'evidence is null exactly when the value is not_stated',
    );
}

/** The posting as the tagger sees it: copied from the 2026-11-28 fetch so the eval runs offline. */
export const PostingInput = z.object({
  ats: z.enum(ATS),
  board: z.string(),
  externalId: z.string(),
  url: z.string().url(),
  title: z.string(),
  locationText: z.string().nullable(),
  descriptionText: z.string(),
});

export const TaggerLabel = z.object({
  id: z.string(), // `${ats}:${board}:${externalId}`
  input: PostingInput,
  role: tag(z.enum([...ROLES, NOT_DEVELOPER])),
  level: tag(z.enum(LEVELS)),
  /** Required years only; preferred-only years are not_stated. */
  yearsMin: tag(z.number().int().min(0).max(30)),
  arrangement: tag(z.enum(ARRANGEMENTS)),
  /** ISO 3166-1 alpha-2 codes; ["*"] means open to anywhere. */
  countries: tag(z.array(z.string().regex(/^([A-Z]{2}|\*)$/)).min(1)),
  /** Skills the posting really names, each with its quote. Canonical lower-case names ("postgresql", "react"). */
  skills: z.array(z.object({ name: z.string().min(1), evidence: z.string().min(1) })),
  /** Why this item is in the set, e.g. "trap: Mobile Veterinarian". */
  note: z.string().optional(),
});
export type TaggerLabel = z.infer<typeof TaggerLabel>;

export const DedupPairLabel = z.object({
  id: z.string(),
  a: PostingInput,
  b: PostingInput,
  sameOpening: z.boolean(),
  why: z.string().min(1),
});
export type DedupPairLabel = z.infer<typeof DedupPairLabel>;

export const TaggerLabelFile = z.array(TaggerLabel);
export const DedupLabelFile = z.array(DedupPairLabel);

/**
 * Eval 8: one question of a real form and the category it asks (or "unknown"), as a person labelled
 * it. `subjects`: the right subjects for a category that has one, in any spelling. `unsure`: the
 * labeller was not sure, so the item is only reported.
 */
export const CategoryLabel = z.object({
  id: z.string().min(1),
  site: z.string().min(1),
  board: z.string().min(1),
  question: z.string().min(1),
  kind: z.enum(QUESTION_KINDS),
  options: z.array(z.string()),
  category: z.string().regex(/^[a-z][a-z0-9_]*$/),
  subjects: z.array(z.string().min(1)).min(1).optional(),
  unsure: z.boolean().optional(),
  note: z.string().optional(),
});
export type CategoryLabel = z.infer<typeof CategoryLabel>;
export const CategoryLabelFile = z.array(CategoryLabel);
