import { type AnswerInput, isAboutCompany, questionKey, type SaveAnswers } from '@jobfily/shared';
import type { Field, Site } from '../form/types';
import type { Typed } from '../fill/stored';
import { looksLikeId, savable } from './savable';

/** One answer, to know it again. */
export const answerKey = (a: AnswerInput) => `${questionKey(a.question)}\n${a.answer}`;

/**
 * The answers the user types, by hand, into the fields Autofill left empty. It only reads the page.
 */
export class TypedAnswers {
  /** Fields that held something when the fill ended: whatever they say is not the user's typing. */
  private readonly filled: Set<string>;
  /** Fields the user did something in. A site can also fill one by itself, from the CV. */
  private readonly touched: Set<string>;
  private readonly known: Set<string>;

  /** Made when a fill ends. `before`: the one of an earlier fill of this page. */
  constructor(
    private readonly site: Site,
    private readonly company: string,
    known: AnswerInput[],
    before: TypedAnswers | null = null,
  ) {
    const full = site.fields().filter((field) => site.read(field).length > 0);
    const byHand = full.filter((field) => before?.isByHand(field)).map((field) => field.id);
    this.touched = new Set(byHand);
    this.filled = new Set(full.map((field) => field.id).filter((id) => !this.touched.has(id)));
    this.known = new Set(known.map(answerKey));
  }

  private isByHand(field: Field): boolean {
    return this.touched.has(field.id) && !this.filled.has(field.id);
  }

  /** Something the user did on the page. False when it was not in a field. */
  notice(event: Event): boolean {
    if (!event.isTrusted) return false;
    const path = event.composedPath();
    const field = this.site.fields().find((f) => path.includes(f.element));
    if (field) this.touched.add(field.id);
    return field !== undefined;
  }

  now(): Typed[] {
    return this.site.fields().flatMap((field) => {
      if (!this.isByHand(field) || !savable(field)) return [];
      const question = field.question.trim();
      const answer = this.site.read(field).join('\n').trim();
      // Only what can be saved whole: an answer to the start of a question is not its answer.
      if (answer === '' || answer.length > 5000 || question.length > 1000) return [];
      if (this.known.has(answerKey({ question, answer }))) return [];
      const aboutCompany = isAboutCompany(question, answer, this.company);
      const group = aboutCompany ? 'company' : 'all';
      return [{ question, answer, aboutCompany, group, save: !looksLikeId(answer) }];
    });
  }

  /** Whether the user answered everything the form insists on. */
  allRequiredAnswered(): boolean {
    return this.site
      .fields()
      .every((field: Field) => !field.required || this.site.read(field).length > 0);
  }
}

/** What to offer: earlier pages' answers and this page's, keeping what the user chose for each. */
export function merge(before: Typed[], now: Typed[], onPage: Set<string>, settled: string[]) {
  const chosen = new Map(before.map((t) => [questionKey(t.question), t]));
  const earlier = before.filter((t) => !onPage.has(questionKey(t.question)));
  const here = now.map((t) => {
    const was = chosen.get(questionKey(t.question));
    if (!was) return t;
    // Half of a number does not look like one yet.
    const save = was.save && (t.save || t.answer === was.answer);
    return { ...t, save, group: t.aboutCompany ? ('company' as const) : was.group };
  });
  const done = new Set(settled);
  return [...earlier, ...here].filter((t) => !done.has(answerKey(t)));
}

/** The ticked answers as Jobfily takes them, in the group the user left each in. */
export function toSave(typed: Typed[]): SaveAnswers {
  const of = (company: boolean) =>
    typed
      .filter((t) => t.save && (t.aboutCompany || t.group === 'company') === company)
      .map(({ question, answer }) => ({ question, answer }))
      .slice(0, 50);
  return { forAllJobs: of(false), forThisJob: of(true) };
}
