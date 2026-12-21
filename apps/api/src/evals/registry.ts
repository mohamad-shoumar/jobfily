import { join } from 'node:path';
import { AiTagger } from '../modules/catalog/application/ai-tagger/ai-tagger.js';
import { PROMPT_VERSION } from '../modules/catalog/application/ai-tagger/prompts.js';
import { openingPrint, sameOpening } from '../modules/catalog/domain/dedup/same-opening.js';
import { tagPosting } from '../modules/catalog/domain/tagger/tag-posting.js';
import {
  CLAUDE_TAG_MODEL,
  ClaudeCliTagModel,
} from '../modules/catalog/infrastructure/ai/claude-cli-tag-model.js';
import { RecordedTagModel } from '../modules/catalog/infrastructure/ai/recorded-tag-model.js';
import { questionKey } from '@jobfily/shared';
import { QuestionCategorizer } from '../modules/autofill/application/question-categorizer/categorizer.js';
import { BATCH_SIZE } from '../modules/autofill/application/question-categorizer/prompt.js';
import type {
  AiTargetOptions,
  CategorizerOptions,
  CategorizerTarget,
  CategoryAnswer,
  PostingInput,
  SameOpeningFn,
  Tagger,
  TaggerTarget,
} from './contracts.js';

/**
 * The code each eval scores. The tagger's fields start as not_stated and are filled in by the taggers.
 * (It sits in apps/api/src rather than the root evals/ folder so the api's typecheck covers it.)
 */
export interface EvalRegistry {
  tagger?: Tagger;
  /** The AI tagger (ADR 012), built per run: replay or record, tune or outside (check, hidden) replies. */
  aiTagger?: (options: AiTargetOptions) => TaggerTarget;
  /** The pair rule attach runs (domain/dedup/same-opening.ts). */
  sameOpening?: SameOpeningFn;
  /** Eval 8: the form-question categorizer, over recorded replies. */
  categorizer?: (options: CategorizerOptions) => CategorizerTarget;
}

/** The recorded replies of the current prompts: one file per prompt version and model. */
export const AI_REPLIES_FILE = `${PROMPT_VERSION}-${CLAUDE_TAG_MODEL}.jsonl`;

/** What the cost figures are: the CLI's total_cost_usd for each call. */
const COST_SOURCE = "API list-price equivalent: the Claude Code CLI's total_cost_usd for each call";

const taggerInput = (p: PostingInput) => ({
  title: p.title,
  locationText: p.locationText,
  descriptionText: p.descriptionText,
});

/**
 * The production AI tagger over recorded replies. "ai" is routed with the code tags as fallback,
 * exactly as production runs it, and also runs the title check alone on every posting so the eval
 * can measure the routing's safety net. "ai-only" gives every posting a full read and keeps no code
 * tag, to see the model on its own.
 */
function aiTagger(options: AiTargetOptions): TaggerTarget {
  // --record starts the Claude Code CLI (`claude` on PATH, signed in) for each reply not recorded yet.
  const live = options.record ? new ClaudeCliTagModel() : undefined;
  const file = join(options.repliesDir, AI_REPLIES_FILE);
  const model = new RecordedTagModel({
    file,
    model: CLAUDE_TAG_MODEL,
    live,
    maxUsd: options.maxUsd,
  });
  const routed = options.mode === 'ai';
  const tagger = new AiTagger(model, routed ? {} : { routing: 'full_read', fallBackToCode: false });
  // Model calls that failed (not a missing recording): only a --record run can have them.
  const errors = new Map<string, number>();
  const failedCall = (detail: string | null) => {
    // A missing recording is counted by the recorded model itself.
    if (detail?.startsWith('MissingReplyError')) return;
    const reason = detail ?? 'unknown';
    errors.set(reason, (errors.get(reason) ?? 0) + 1);
  };
  return {
    title: routed
      ? `ai tagger: code rules + ${tagger.version}, routed, code tags as fallback`
      : `ai-only: ${tagger.version}, a full read of every posting, no code fallback`,
    costSource: COST_SOURCE,
    tag: async (posting) => {
      const result = await tagger.tag(taggerInput(posting)).catch((error: Error) => {
        failedCall(`${error.name}: ${error.message}`); // the CLI is missing or signed out
        throw error;
      });
      if (result.fallback === 'model_error') failedCall(result.fallbackDetail);
      // After the routed call, so a title check it already made is served from the recording.
      const audit = routed ? await tagger.checkTitle(posting.title) : null;
      if (audit?.failure?.fallback === 'model_error') failedCall(audit.failure.detail);
      return {
        ...result.tags,
        path: result.path,
        fallback: result.fallback,
        titleVerdict: result.titleVerdict,
        calls: result.calls,
        ...(audit === null ? {} : { auditTitle: audit.verdict, auditUsage: audit.usage }),
      };
    },
    finish: () => {
      const { missing, recorded, spentUsd } = model.stats;
      const notes = options.record
        ? [`recorded ${recorded} new replies to ${file}, $${spentUsd.toFixed(4)} at API list price`]
        : [];
      const failedCalls = [...errors.values()].reduce((a, b) => a + b, 0);
      const [commonest] = [...errors].sort((a, b) => b[1] - a[1]);
      let cannotRun: string | null = null;
      if (missing > 0) {
        cannotRun =
          `${missing} recorded ${missing === 1 ? 'reply is' : 'replies are'} missing from ${file}: ` +
          'record them with --record (runs the Claude Code CLI; see evals/tagger/README.md)';
      } else if (failedCalls > 0) {
        cannotRun = `${failedCalls} model calls failed; the most common error: ${commonest![0]}`;
      }
      return { cannotRun, notes };
    },
  };
}

const evalPrint = (p: PostingInput) =>
  openingPrint({
    company: p.board,
    board: `${p.ats}/${p.board}`,
    title: p.title,
    locationText: p.locationText,
    descriptionText: p.descriptionText,
  });

/**
 * The question categorizer as `pnpm categorize-questions` runs it: batches of BATCH_SIZE, in the
 * labels' order, so the same labels make the same prompts and replay their recorded replies.
 */
function categorizer(options: CategorizerOptions): CategorizerTarget {
  const live = options.record ? new ClaudeCliTagModel() : undefined;
  const probe = new QuestionCategorizer({
    name: CLAUDE_TAG_MODEL,
    complete: () => Promise.reject(),
  });
  const file = join(options.repliesDir, `${probe.version}.jsonl`);
  const model = new RecordedTagModel({
    file,
    model: CLAUDE_TAG_MODEL,
    live,
    maxUsd: options.maxUsd,
  });
  const categorize = new QuestionCategorizer(model);
  let failed = 0;
  return {
    title: `question categorizer ${categorize.version}`,
    categorize: async (questions) => {
      const answers: (CategoryAnswer | undefined)[] = [];
      for (let i = 0; i < questions.length; i += BATCH_SIZE) {
        const batch = questions.slice(i, i + BATCH_SIZE).map((q) => ({
          key: questionKey(q.question),
          question: q.question.trim(),
          kind: q.kind,
          options: q.options,
        }));
        const { results, failure } = await categorize.categorize(batch);
        if (results === null && !failure?.startsWith('MissingReplyError')) failed += 1;
        answers.push(...(results ?? batch.map(() => undefined)));
      }
      return answers;
    },
    finish: () => {
      const { missing, recorded, spentUsd } = model.stats;
      const notes = options.record
        ? [`recorded ${recorded} new replies to ${file}, $${spentUsd.toFixed(4)} at API list price`]
        : [];
      if (missing > 0)
        return {
          cannotRun:
            `${missing} recorded ${missing === 1 ? 'reply is' : 'replies are'} missing from ${file}: ` +
            'record them with --record (runs the Claude Code CLI)',
          notes,
        };
      return {
        cannotRun: failed > 0 ? `${failed} batches failed: their replies did not read` : null,
        notes,
      };
    },
  };
}

export const registry: EvalRegistry = {
  tagger: (p) => tagPosting(taggerInput(p)),
  aiTagger,
  // Each posting's print as attach stores it, compared by the same rule. Eval postings carry the
  // board slug, not a display name: the slug stands in for the company, and ats/slug names the board.
  sameOpening: (a, b) => sameOpening(evalPrint(a), evalPrint(b)),
  categorizer,
};
