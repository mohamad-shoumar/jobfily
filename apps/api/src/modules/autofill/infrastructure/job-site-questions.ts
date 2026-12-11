import { FormQuestion } from '@jobfily/shared';
import { z } from 'zod';
import type { HttpClient } from '../../catalog/application/ports/board-source.js';
import type { Ats } from '../../catalog/domain/taxonomy.js';
import type { FillJob } from '../application/ports/fill-jobs.js';
import type { FormQuestionSource } from '../application/ports/form-question-source.js';

type Kind = FormQuestion['kind'];

/** More at once than this are not asked: requests to one site go out a second apart. */
const MAX_AT_ONCE = 5;
/** The most questions AutofillReport takes of one form. */
const MAX_QUESTIONS = 200;

/** A question cut to what the contract takes; null when it has no words. */
function formQuestion(
  label: string,
  kind: Kind,
  required: boolean,
  options: string[] = [],
): FormQuestion | null {
  const shown = options.map((o) => o.trim().slice(0, 300).trim()).filter((o) => o !== '');
  const isYesNo =
    kind === 'choice' &&
    shown.length === 2 &&
    ['no', 'yes'].every((word) => shown.some((o) => o.toLowerCase() === word));
  const parsed = FormQuestion.safeParse({
    question: label.trim().slice(0, 1000),
    kind: isYesNo ? 'yes_no' : kind,
    required,
    options: shown.slice(0, 300),
  });
  return parsed.success ? parsed.data : null;
}

/** The entries that read as `schema`; one that does not is left out. */
const readable = <T>(schema: z.ZodType<T>, entries: unknown[]): T[] =>
  entries.flatMap((entry) => {
    const parsed = schema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });

const list = z.array(z.unknown()).nullish();
const labels = z.array(z.object({ label: z.string() })).nullish();

// Greenhouse: https://developers.greenhouse.io/job-board.html#retrieve-a-job with questions=true.
const GreenhouseReply = z.object({
  questions: z.array(z.unknown()),
  location_questions: list,
  compliance: z.array(z.object({ questions: list })).nullish(),
  demographic_questions: z.object({ questions: list }).nullish(),
});
const GreenhouseQuestion = z.object({
  label: z.string(),
  required: z.boolean().nullish(),
  fields: z.array(z.object({ type: z.string(), values: labels })).min(1),
});
const GreenhouseSurveyQuestion = z.object({
  label: z.string(),
  required: z.boolean().nullish(),
  type: z.string(),
  answer_options: labels,
});
const GREENHOUSE_KINDS: Record<string, Kind> = {
  textarea: 'long_text',
  input_file: 'file',
  multi_value_single_select: 'choice',
  multi_value_multi_select: 'multi_choice',
};

function greenhouseQuestions(reply: unknown): (FormQuestion | null)[] {
  const form = GreenhouseReply.parse(reply);
  const asked = [
    ...form.questions,
    ...(form.location_questions ?? []),
    ...(form.compliance ?? []).flatMap((c) => c.questions ?? []),
  ];
  return [
    ...readable(GreenhouseQuestion, asked).map(({ label, required, fields }) => {
      // A file question has a second field, the same as text; the first one says what it is.
      const { type, values } = fields[0]!;
      if (type === 'input_hidden') return null;
      const options = (values ?? []).map((v) => v.label);
      return formQuestion(label, GREENHOUSE_KINDS[type] ?? 'text', required ?? false, options);
    }),
    ...readable(GreenhouseSurveyQuestion, form.demographic_questions?.questions ?? []).map((q) =>
      formQuestion(
        q.label,
        GREENHOUSE_KINDS[q.type] ?? 'text',
        q.required ?? false,
        (q.answer_options ?? []).map((o) => o.label),
      ),
    ),
  ];
}

// Workable: what its own form page reads; no documentation, so the recorded replies are the contract.
const WorkableReply = z.array(z.object({ fields: z.array(z.unknown()) }));
const WorkableField = z.object({
  /** A consent box has none: it is no question. */
  label: z.string(),
  type: z.string(),
  required: z.boolean().nullish(),
  options: z.array(z.object({ value: z.string() })).nullish(),
  singleOption: z.boolean().nullish(),
});
const WORKABLE_KINDS: Record<string, Kind> = {
  paragraph: 'long_text',
  number: 'number',
  date: 'date',
  file: 'file',
};

function workableQuestions(reply: unknown): (FormQuestion | null)[] {
  const fields = WorkableReply.parse(reply).flatMap((section) => section.fields);
  return readable(WorkableField, fields).map((field) => {
    const required = field.required ?? false;
    // The lists of jobs and schools, filled from the work history.
    if (field.type === 'group') return null;
    if (field.type === 'boolean')
      return formQuestion(field.label, 'choice', required, ['Yes', 'No']);
    const options = (field.options ?? []).map((o) => o.value);
    const choice = field.singleOption === false ? 'multi_choice' : 'choice';
    const kind = options.length > 0 ? choice : (WORKABLE_KINDS[field.type] ?? 'text');
    return formQuestion(field.label, kind, required, options);
  });
}

/**
 * Where each job site says, in public, what a form asks. Ashby's robots.txt disallows its address, and
 * Lever has none, so neither is asked: the extension reads those forms when it fills them.
 */
const SITES: Partial<
  Record<Ats, { url(job: FillJob): string; read(reply: unknown): (FormQuestion | null)[] }>
> = {
  greenhouse: {
    url: ({ boardSlug, externalId }) =>
      `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardSlug)}/jobs/${encodeURIComponent(externalId)}?questions=true`,
    read: greenhouseQuestions,
  },
  workable: {
    url: ({ externalId }) =>
      `https://apply.workable.com/api/v1/jobs/${encodeURIComponent(externalId)}/form`,
    read: workableQuestions,
  },
};

/** Asks the job site, politely (the HttpClient keeps its pace); whatever goes wrong is "not said". */
export class JobSiteQuestions implements FormQuestionSource {
  private asking = 0;

  constructor(private readonly http: HttpClient) {}

  async read(job: FillJob): Promise<FormQuestion[] | null> {
    const site = SITES[job.ats];
    if (!site || this.asking >= MAX_AT_ONCE) return null;
    this.asking += 1;
    try {
      const questions = site.read(await this.http.getJson(site.url(job)));
      return questions.filter((q) => q !== null).slice(0, MAX_QUESTIONS);
    } catch {
      return null;
    } finally {
      this.asking -= 1;
    }
  }
}
