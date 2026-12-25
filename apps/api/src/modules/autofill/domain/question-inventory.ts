import { type FormQuestion, questionKey } from '@jobfily/shared';

/** One question as forms ask it, once per question key, with what was seen of it. */
export interface SeenQuestion {
  key: string;
  /** The wording seen first. */
  question: string;
  kind: FormQuestion['kind'];
  options: string[];
}

/**
 * Each question once, by the key saved answers are stored under, in key order (so the batches a
 * model is asked are the same on every run). The first wording seen is kept, and the options of the
 * first asking that had any: a choice says more about what is asked than a text box.
 */
export function distinctQuestions(questions: Iterable<FormQuestion>): SeenQuestion[] {
  const seen = new Map<string, SeenQuestion>();
  for (const { question, kind, options } of questions) {
    const key = questionKey(question);
    if (key === '') continue;
    const before = seen.get(key);
    if (!before) seen.set(key, { key, question: question.trim(), kind, options: [...options] });
    else if (before.options.length === 0 && options.length > 0)
      seen.set(key, { ...before, kind, options: [...options] });
  }
  return [...seen.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
