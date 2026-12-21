import { UNKNOWN_CATEGORY, categoryOf, subjectOf } from '@jobfily/shared';
import { z } from 'zod';

/** What the model said of one question, checked: a category on the list, or unknown. */
export interface Categorised {
  category: string;
  /** For a category with a subject; null otherwise. */
  subject: string | null;
  /** Only a category on the list, with its subject when it has one, can be confident. */
  confident: boolean;
}

const MAX_SUBJECT = 100;

const Answer = z.object({
  n: z.number().int().min(1),
  category: z.string().max(100),
  subject: z.string().max(400).nullish(),
  sure: z.boolean(),
});
const Reply = z.object({ answers: z.array(Answer).max(1000) });

/** The JSON object in a reply, also when the model wrapped it in a code fence. */
function json(content: string): unknown {
  const text = content
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function checked(answer: z.infer<typeof Answer>): Categorised {
  const category = categoryOf(answer.category);
  if (category === null) return { category: UNKNOWN_CATEGORY, subject: null, confident: false };
  if (!category.subject) return { category: category.id, subject: null, confident: answer.sure };
  const subject = subjectOf(answer.subject);
  const fits = subject !== null && subject.length <= MAX_SUBJECT;
  return {
    category: category.id,
    subject: fits ? subject : null,
    // Without its subject an answer of such a category says too little to be reused.
    confident: answer.sure && fits,
  };
}

/**
 * The model's reply to a batch of `size` questions, one result each, in order; null when the reply is
 * not one answer for each question (it is untrusted text: nothing else of it is kept).
 */
export function readReply(content: string, size: number): Categorised[] | null {
  const parsed = Reply.safeParse(json(content));
  if (!parsed.success) return null;
  const { answers } = parsed.data;
  if (answers.length !== size) return null;
  const byN = new Map(answers.map((a) => [a.n, a]));
  if (byN.size !== size) return null;
  const results: Categorised[] = [];
  for (let n = 1; n <= size; n++) {
    const answer = byN.get(n);
    if (!answer) return null;
    results.push(checked(answer));
  }
  return results;
}
