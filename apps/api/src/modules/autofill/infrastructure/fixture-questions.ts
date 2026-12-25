import { FormQuestion } from '@jobfily/shared';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { readSiteReply } from './job-site-questions.js';

/** The extension's recorded questions of real forms, one JSON line each. */
const RECORDED = 'apps/extension/src/answers/__fixtures__/questions.jsonl';
/** The api's recorded Greenhouse and Workable replies: `<site>-<board>-<id>.json`. */
const REPLIES = 'apps/api/src/modules/autofill/infrastructure/__fixtures__';

const Recorded = FormQuestion.partial({ options: true }).extend({
  /** Set on a field of one job or school of the work history: it means nothing alone. */
  row: z.unknown().optional(),
});

/**
 * Every question of the real forms saved in the repo (`root` is the repo's folder): the extension's
 * recorded questions, less the fields inside a row of the work history, and the questions of the
 * api's recorded job-site replies. Repeats are left in; a line that does not read is skipped.
 */
export function fixtureQuestions(root: string): FormQuestion[] {
  const recorded = readFileSync(join(root, RECORDED), 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .flatMap((line) => {
      const parsed = Recorded.safeParse(JSON.parse(line));
      if (!parsed.success || parsed.data.row !== undefined) return [];
      const { question, kind, required, options = [] } = parsed.data;
      return [{ question, kind, required, options }];
    });
  const replies = readdirSync(join(root, REPLIES))
    .filter((file) => file.endsWith('.json'))
    .flatMap((file) => {
      const site = file.split('-')[0];
      if (site !== 'greenhouse' && site !== 'workable') return [];
      const { reply } = JSON.parse(readFileSync(join(root, REPLIES, file), 'utf8')) as {
        reply: unknown;
      };
      return readSiteReply(site, reply);
    });
  return [...recorded, ...replies];
}
