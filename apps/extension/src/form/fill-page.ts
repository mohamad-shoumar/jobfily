import type { AutofillPlan, FormQuestion } from '@jobfily/shared';
import { type Answers, answers as realAnswers } from './answer';
import { clearHighlights, highlight } from './highlight';
import { agrees } from './read-back';
import { holdSubmits } from './safety';
import type { Answer, Field, PageResult, ResumeFile, Site } from './types';
import { after, turn, until } from './wait';

/**
 * Fills one page: asks the site for its questions and the plan for the answers, sets them, reads
 * them back, and looks again for questions the answers revealed. What already holds a value is left
 * as it is; what fails twice is left for the user.
 */

export interface FillOptions {
  /** Ends the fill: what is done by then is the result. */
  signal: AbortSignal;
  /** The time in milliseconds (Date.now): for the steps, and for "today" in answers. */
  now: () => number;
  onProgress?: (page: PageResult) => void;
  /** The rules that decide the answers; the real ones unless given. */
  answers?: Answers;
}

const ROUNDS = 5;
/** A hidden tab runs the page's own timers once a second: parts of a form may come that late. */
const LATE_MS = 1100;
const FIELD_MS = 15_000;
const UPLOAD_MS = 45_000;

/** How one question went: filled by us, held a value already, or left for the user. */
type Outcome =
  | { how: 'filled'; answer: Answer; shown: string[] }
  | { how: 'held' }
  /** `failed`: we tried, so what the field holds cannot be trusted. */
  | { how: 'left'; failed: boolean };

const LEFT: Outcome = { how: 'left', failed: false };
const FAILED: Outcome = { how: 'left', failed: true };

export async function fillPage(
  site: Site,
  plan: AutofillPlan,
  resume: ResumeFile | null,
  options: FillOptions,
): Promise<PageResult> {
  const { signal, now, onProgress } = options;
  const answers = options.answers ?? realAnswers;
  const steps: PageResult['steps'] = [];
  const timed = async <T>(step: string, work: () => Promise<T>): Promise<T> => {
    const start = now();
    try {
      return await work();
    } finally {
      steps.push({ step, ms: Math.round(now() - start) });
    }
  };

  clearHighlights(document);
  const page = await timed('ready', () => site.ready(signal));
  if (page !== 'form') return { page, ...count([], new Map(), new Map()), hasNext: false, steps };

  const outcomes = new Map<string, Outcome>();
  /** The options of the lists that were opened to see them. */
  const opened = new Map<string, string[]>();
  const besideOthers = (field: Field) =>
    field.kind === 'file' ||
    (typeof site.overlaps === 'function' ? site.overlaps(field) : site.overlaps === true);
  let fields: Field[] = [];
  /** The form went away while it was filled. */
  let gone = false;
  const result = (hasNext: boolean): PageResult => ({
    page: gone ? 'no_form' : page,
    ...count(fields, outcomes, opened),
    hasNext,
    steps: [...steps],
  });

  const fill = async (field: Field): Promise<void> => {
    const ours = outcomes.get(field.id)?.how === 'left';
    if (!ours && site.read(field).length > 0) {
      outcomes.set(field.id, { how: 'held' });
      return;
    }
    outcomes.set(field.id, LEFT);
    if (field.userOnly || hands.on(field)) return;
    let choices = field.options;
    if (answers.needsOptions(field)) opened.set(field.id, (choices = await site.options(field)));
    const found = answers.answerFor(field, choices, plan, new Date(now()));
    if (found === null || (found.answer.kind === 'resume' && resume === null)) return;
    outcomes.set(field.id, FAILED);
    const set = await site.fill(field, found.answer, resume);
    const shown = site.read(field);
    if (set.ok && agrees(found.answer, field, shown))
      outcomes.set(field.id, { how: 'filled', answer: found.answer, shown });
    // The site's list has nothing that fits: asking again would not help.
    else if (!set.ok && set.why === 'no_option' && shown.length === 0) outcomes.set(field.id, LEFT);
  };

  /** One field, with a limit, and without letting its failure stop the others. */
  const attempt = async (field: Field): Promise<boolean> => {
    await timed(field.kind === 'file' ? `file ${field.id}` : field.id, () =>
      within(fill(field), besideOthers(field) ? UPLOAD_MS : FIELD_MS, signal),
    ).catch((error: unknown) => console.warn('Joblify could not fill a field:', error));
    onProgress?.(result(false));
    return outcomes.get(field.id)?.how !== 'left';
  };

  const fillAll = async (todo: Field[]): Promise<void> => {
    // Those that may overlap start at once, and the rest of their order go beside them, one by one.
    for (const group of byOrder(site, todo)) {
      if (signal.aborted) break;
      const beside = Promise.all(group.filter(besideOthers).map(attempt));
      for (const field of group) {
        if (signal.aborted) break;
        if (!besideOthers(field)) await attempt(field);
      }
      await beside;
    }
  };

  const hands = watchHands(site);
  // A list that opens scrolls itself into view.
  const { scrollX: left, scrollY: top } = window;
  const release = holdSubmits(document);
  // Whoever ends the fill gives the form back at once, even while a step still hangs.
  signal.addEventListener('abort', release);
  try {
    await timed('rows', () =>
      within(site.openRows(answers.rowCounts(plan)), FIELD_MS, signal).catch((error: unknown) =>
        console.warn('Joblify could not add rows:', error),
      ),
    );
    const start = performance.now();
    const unseen = () => site.fields().filter((field) => !outcomes.has(field.id));
    for (let round = 0; round < ROUNDS && !signal.aborted; round += 1) {
      let fresh = unseen();
      if (fresh.length === 0) {
        const rest = document.hidden ? LATE_MS - (performance.now() - start) : 0;
        if (rest <= 0) break;
        const late = new AbortController();
        const ends = [signal, late.signal];
        const cancel = after(rest, () => late.abort());
        await until(() => (unseen().length > 0 ? true : null), FIELD_MS, AbortSignal.any(ends));
        cancel();
        fresh = unseen();
      }
      fields = site.fields();
      if (fresh.length === 0) break;
      await fillAll(fresh);
      // Once more, on what the page holds now: it may have redrawn the field meanwhile.
      const failed = site.fields().filter((field) => outcomes.get(field.id) === FAILED);
      if (!signal.aborted) await fillAll(failed);
      await turn();
    }
    // A CV reader or a late start of the page may have undone an answer.
    fields = site.fields();
    const undone = fields.filter((field) => {
      const outcome = outcomes.get(field.id);
      return outcome?.how === 'filled' && !hands.on(field) && changed(outcome, site.read(field));
    });
    for (const field of undone) outcomes.set(field.id, FAILED);
    if (!signal.aborted) await fillAll(undone);
    fields = withUploads(site.fields(), fields, outcomes);
    gone = outcomes.size > 0 && fields.length === 0;
    for (const field of fields) {
      // The rest may have been filled meanwhile, by the user or by the site from the CV.
      const outcome = outcomes.get(field.id);
      if ((outcome?.how === 'filled' || outcome === FAILED) && !hands.on(field)) continue;
      outcomes.set(field.id, site.read(field).length > 0 ? { how: 'held' } : LEFT);
    }
  } finally {
    release();
    signal.removeEventListener('abort', release);
    hands.stop();
    if (!hands.moved() && window.scrollY !== top)
      window.scrollTo({ left, top, behavior: 'instant' });
  }
  highlight(
    document,
    site,
    fields.filter((field) => isLeft(outcomes, field)),
  );
  return result(site.next() !== null);
}

const isLeft = (outcomes: Map<string, Outcome>, field: Field) =>
  outcomes.get(field.id)?.how === 'left';

const changed = (outcome: Outcome & { how: 'filled' }, shown: string[]) =>
  shown.join('\n') !== outcome.shown.join('\n');

/** In the site's order, and then as on the page. */
function byOrder(site: Site, fields: Field[]): Field[][] {
  const groups = new Map<number, Field[]>();
  for (const field of fields) {
    const order = site.order(field);
    groups.set(order, [...(groups.get(order) ?? []), field]);
  }
  return [...groups].sort(([a], [b]) => a - b).map(([, group]) => group);
}

/** The fields now, and those that took a file and then left the page: some sites do that. */
function withUploads(now: Field[], before: Field[], outcomes: Map<string, Outcome>): Field[] {
  const here = new Set(now.map((field) => field.id));
  const gone = before.filter(
    (field) =>
      field.kind === 'file' && !here.has(field.id) && outcomes.get(field.id)?.how === 'filled',
  );
  return [...now, ...gone];
}

function count(fields: Field[], outcomes: Map<string, Outcome>, opened: Map<string, string[]>) {
  const needsYou = fields
    .filter((field) => isLeft(outcomes, field) || !outcomes.has(field.id))
    .map((field) => ({ id: field.id, question: questionText(field), required: field.required }))
    .sort((a, b) => Number(b.required) - Number(a.required));
  return {
    filled: fields.length - needsYou.length,
    total: fields.length,
    needsYou,
    questions: fields.map((field): FormQuestion => ({
      question: questionText(field),
      kind: field.kind,
      required: field.required,
      options: (opened.get(field.id) ?? field.options)
        .map((option) => option.trim().slice(0, 300))
        .filter((option) => option !== '')
        .slice(0, 300),
    })),
  };
}

const questionText = (field: Field) =>
  field.question.trim().slice(0, 1000).trim() || 'A question without a label';

/** `work`, given up after `ms` or when `signal` aborts. */
function within<T>(work: Promise<T>, ms: number, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const give = () => reject(new Error('took too long'));
    const limit = setTimeout(give, ms);
    signal.addEventListener('abort', give);
    if (signal.aborted) give();
    work.then(resolve, reject).finally(() => {
      clearTimeout(limit);
      signal.removeEventListener('abort', give);
    });
  });
}

/**
 * Notices the user's own hands on a question: from then on it is theirs, also when the page draws
 * its box anew. Script events do not count. And whether the user was at work on the page at all,
 * which is then theirs to scroll.
 */
function watchHands(site: Site) {
  const touched = new Set<string>();
  let moved = false;
  const note = ({ isTrusted, target }: Event) => {
    if (!isTrusted || !(target instanceof Node)) return;
    moved = true;
    for (const field of site.fields()) if (field.element.contains(target)) touched.add(field.id);
  };
  const over = new AbortController();
  const listen = { capture: true, passive: true, signal: over.signal };
  for (const event of ['pointerdown', 'keydown']) document.addEventListener(event, note, listen);
  for (const event of ['wheel', 'touchmove'])
    document.addEventListener(event, () => (moved = true), listen);
  return {
    on: (field: Field) => touched.has(field.id),
    moved: () => moved,
    stop: () => over.abort(),
  };
}
