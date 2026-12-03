import { join } from 'node:path';
import { AiTagger } from '../modules/catalog/application/ai-tagger/ai-tagger.js';
import { PROMPT_VERSION } from '../modules/catalog/application/ai-tagger/prompts.js';
import { dedupKey } from '../modules/catalog/domain/dedup/dedup-key.js';
import { tagPosting } from '../modules/catalog/domain/tagger/tag-posting.js';
import {
  DEEPSEEK_MODEL,
  DeepSeekTagModel,
} from '../modules/catalog/infrastructure/ai/deepseek-tag-model.js';
import { DEEPSEEK_FLASH_PEAK } from '../modules/catalog/infrastructure/ai/price.js';
import { RecordedTagModel } from '../modules/catalog/infrastructure/ai/recorded-tag-model.js';
import {
  EvalSetupError,
  type AiTargetOptions,
  type DedupKeyFn,
  type PostingInput,
  type Tagger,
  type TaggerTarget,
} from './contracts.js';

/**
 * The code each eval scores. The tagger's fields start as not_stated and are filled in by the taggers.
 * (It sits in apps/api/src rather than the root evals/ folder so the api's typecheck covers it.)
 */
export interface EvalRegistry {
  tagger?: Tagger;
  /** The AI tagger (ADR 012), built per run: replay or record, tune or hidden replies. */
  aiTagger?: (options: AiTargetOptions) => TaggerTarget;
  dedupKey?: DedupKeyFn;
}

/** The recorded replies of the current prompts: one file per prompt version and model. */
export const AI_REPLIES_FILE = `${PROMPT_VERSION}-${DEEPSEEK_MODEL}.jsonl`;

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
  let live: DeepSeekTagModel | undefined;
  if (options.record) {
    const apiKey = options.env.DEEPSEEK_API_KEY;
    if (!apiKey) throw new EvalSetupError('DEEPSEEK_API_KEY is not set: --record calls the model');
    live = new DeepSeekTagModel({ apiKey });
  }
  const file = join(options.repliesDir, AI_REPLIES_FILE);
  const model = new RecordedTagModel({
    file,
    model: DEEPSEEK_MODEL,
    live,
    maxUsd: options.maxUsd,
    price: DEEPSEEK_FLASH_PEAK,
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
    price: DEEPSEEK_FLASH_PEAK,
    tag: async (posting) => {
      const result = await tagger.tag(taggerInput(posting));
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
        ? [`recorded ${recorded} new replies to ${file}, about $${spentUsd.toFixed(4)}`]
        : [];
      const failedCalls = [...errors.values()].reduce((a, b) => a + b, 0);
      const [commonest] = [...errors].sort((a, b) => b[1] - a[1]);
      let cannotRun: string | null = null;
      if (missing > 0) {
        cannotRun =
          `${missing} recorded ${missing === 1 ? 'reply is' : 'replies are'} missing from ${file}: ` +
          'record them with --record (needs DEEPSEEK_API_KEY; see evals/tagger/README.md)';
      } else if (failedCalls > 0) {
        cannotRun = `${failedCalls} model calls failed; the most common error: ${commonest![0]}`;
      }
      return { cannotRun, notes };
    },
  };
}

export const registry: EvalRegistry = {
  tagger: (p) => tagPosting(taggerInput(p)),
  aiTagger,
  // Eval postings carry the board slug, not a display name; the slug stands in for the company.
  dedupKey: (p) => dedupKey({ company: p.board, title: p.title, locationText: p.locationText }),
};
