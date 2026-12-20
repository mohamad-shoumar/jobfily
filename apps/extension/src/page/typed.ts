import type { Field, Site } from '../form/types';
import { looksLikeId, savable } from './savable';

/** The longest question and answer Jobfily keeps whole. */
const MAX_QUESTION = 1000;
const MAX_ANSWER = 5000;

/**
 * The answers the user gives in the form's fields, by hand: in a field the fill left empty, or one it
 * filled and they changed. It only reads the page. Made when a fill ends, so what the fill wrote is
 * where each field starts from.
 */
export class TypedAnswers {
  /** Fields the user did something in. A site can also fill one by itself, from the CV. */
  private readonly touched: Set<string>;
  /** What each field said when the fill ended, or when its answer was last kept. */
  private readonly last = new Map<string, string>();

  /** `before`: the one of an earlier fill of this page. */
  constructor(
    private readonly site: Site,
    before: TypedAnswers | null = null,
  ) {
    this.touched = new Set(before?.touched);
    for (const field of site.fields()) {
      const kept = before?.last.get(field.id);
      this.last.set(field.id, kept ?? this.answerIn(field));
    }
  }

  /**
   * Something the user did on the page: the field it was in, or null. Only leaving a field is not
   * doing something in it: a site may have written there by itself.
   */
  notice(event: Event): Field | null {
    if (!event.isTrusted) return null;
    const path = event.composedPath();
    const field = this.site.fields().find((f) => path.includes(f.element)) ?? null;
    if (field && event.type !== 'focusout') this.touched.add(field.id);
    return field;
  }

  /**
   * The user's answer in the field, when there is one to keep: they changed it since the fill or
   * since it was last kept, it is whole, and it is not one only they may give each time. An emptied
   * field takes nothing away.
   */
  toKeep(field: Field): string | null {
    if (!this.touched.has(field.id) || !savable(field)) return null;
    const answer = this.answerIn(field);
    if (answer === '' || answer === (this.last.get(field.id) ?? '')) return null;
    if (answer.length > MAX_ANSWER || field.question.trim().length > MAX_QUESTION) return null;
    return looksLikeId(answer) ? null : answer;
  }

  /** The answer was kept, or the user took it back: it is not kept again until it changes. */
  kept(field: Field, answer: string): void {
    this.last.set(field.id, answer);
  }

  /** Jobfily did not keep it: leaving the field again tries again. */
  notKept(field: Field): void {
    this.last.delete(field.id);
  }

  private answerIn(field: Field): string {
    return this.site.read(field).join('\n').trim();
  }
}
