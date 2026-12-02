import type { z } from 'zod';
import type {
  Arrangement,
  Level,
  NOT_DEVELOPER,
  Role,
  Tagged,
} from '../modules/catalog/domain/taxonomy.js';
import type { PostingInput as PostingInputSchema } from './labels.js';

/**
 * What the code under test must implement for the evals in docs/evals.md.
 * The eval runner never trusts these types at run time: it scores whatever the code returns, and an
 * answer that is missing, empty or has no quoted words is counted as wrong (see score-tagger.ts).
 */
export type PostingInput = z.infer<typeof PostingInputSchema>;

export type RoleAnswer = Role | typeof NOT_DEVELOPER;

/** A skill the posting names, with the words quoted from it. `name` is the canonical lower-case name. */
export interface SkillAnswer {
  name: string;
  evidence: string;
}

/** Every tag carries the posting's own words (`evidence`), or `not_stated` with `evidence: null`. */
export interface TaggerAnswer {
  role: Tagged<RoleAnswer>;
  level: Tagged<Level>;
  /** Required years only; preferred-only years are not_stated. */
  yearsMin: Tagged<number>;
  arrangement: Tagged<Arrangement>;
  /** ISO 3166-1 alpha-2 codes; ["*"] means open to anywhere. */
  countries: Tagged<string[]>;
  skills: SkillAnswer[];
}

export type Tagger = (input: PostingInput) => TaggerAnswer;

/** Two postings of the same opening get the same key; different openings never do (data rule 2). */
export type DedupKeyFn = (posting: PostingInput) => string;
