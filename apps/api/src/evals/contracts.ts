import type { z } from 'zod';
import type {
  Arrangement,
  Level,
  NOT_DEVELOPER,
  Role,
  Tagged,
} from '../modules/catalog/domain/taxonomy.js';
import type { CategoryLabel, PostingInput as PostingInputSchema } from './labels.js';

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

/** The code tagger answers at once; a tagger that asks a model returns a promise. */
export type Tagger = (input: PostingInput) => TaggerAnswer | Promise<TaggerAnswer>;

/** What the runner needs to start the AI tagger (`pnpm eval tagger`, see evals/tagger/README.md). */
export interface AiTargetOptions {
  /** "ai": routed, with the code tags as fallback (production). "ai-only": a full read of every posting, no fallback. */
  mode: 'ai' | 'ai-only';
  /** Folder of the recorded replies files: evals/tagger/replies, or the outside folder's for --hidden and --check. */
  repliesDir: string;
  /** Call the model for replies not recorded yet, and record them. Off: a missing reply stops the run. */
  record: boolean;
  /** Live calls stop once a --record run's calls have cost this many US dollars, as the model reports it. */
  maxUsd: number;
  env: Record<string, string | undefined>;
}

/** What the AI tagger reports once every item is tagged. */
export interface TaggerTargetFinish {
  /** Set when the run can't be trusted (replies missing): the runner exits 2 with it. */
  cannotRun: string | null;
  /** Lines printed after the table (replies recorded, money spent). Totals only: safe on a hidden or check run. */
  notes?: string[];
}

/**
 * A tagger the runner scores with extra numbers: routing, eval 12 and cost. `tag` returns a
 * TaggerAnswer plus how it was made (`path`, `calls`, `fallback`, ...), read by score-routing.ts.
 */
export interface TaggerTarget {
  /** One line naming what is scored, printed above its table. */
  title: string;
  /** What the cost figures in the calls' usage are, printed above the cost lines. */
  costSource: string;
  tag: (input: PostingInput) => Promise<unknown>;
  finish: () => TaggerTargetFinish;
}

/** Thrown when a tagger can't start: the eval exits 2 with this message. */
export class EvalSetupError extends Error {}

/**
 * The pair rule (data rule 2): true when the two postings are one opening, false when they are two.
 * Any other answer, or a throw, is never right (see score-dedup.ts).
 */
export type SameOpeningFn = (a: PostingInput, b: PostingInput) => boolean;

/** Eval 8: what the categorizer says of one question (a category id or "unknown"). */
export interface CategoryAnswer {
  category: string;
  subject: string | null;
  confident: boolean;
}

/** What the runner needs to start the question categorizer (`pnpm eval categories`). */
export interface CategorizerOptions {
  /** Folder of the recorded replies: evals/categories/replies, or the outside folder's. */
  repliesDir: string;
  record: boolean;
  maxUsd: number;
}

/** The categorizer the runner scores: every item at once, in batches as production asks them. */
export interface CategorizerTarget {
  title: string;
  categorize: (
    questions: { question: string; kind: CategoryLabel['kind']; options: string[] }[],
  ) => Promise<(CategoryAnswer | undefined)[]>;
  finish: () => TaggerTargetFinish;
}
