import { type Outcome, SAVE } from './ashby-calls';
import { C, field, save, search, wanted, watch, type Parts, type Widget } from './ashby-page';
import { matches } from './match';
import { choose, inTurn, leave, text, turn, type } from './react';

// Each change saves the whole list, so the saves must not overtake each other.
const onEducation = inTurn();

/** The schools list: several questions in one, once per school. */

export const schoolBoxes = (question: HTMLElement) => {
  const entries = [...question.querySelectorAll<HTMLElement>(`.${C}-input-education-entry`)];
  return entries.length > 0 ? entries : [question]; // no box around the only one
};
const part = (box: HTMLElement, name: string) =>
  box.querySelector<HTMLInputElement>(`input[id$="-${name}"]`);
const partLabel = (box: HTMLElement, name: string) => box.querySelector(`label[for$="-${name}"]`);

/** Has the page save the list now; by itself it does so a moment after the last change. */
async function saveNow(box: HTMLElement): Promise<void> {
  const typed = part(box, 'degree') ?? part(box, 'major');
  if (typed) await leave(typed);
  // Nothing to leave: hold the line until that moment has passed, so the save is taken for this one's.
  else await watch().since(SAVE, performance.now(), 3000);
}

/** Changes to a school that wait for their turn: they are made together, and saved once. */
const waiting = new Map<
  HTMLElement,
  { changes: (() => Promise<void>)[]; saved: Promise<Outcome> }
>();

export function saveSchool(box: HTMLElement, change: () => Promise<void>): Promise<Outcome> {
  const others = waiting.get(box);
  if (others) {
    others.changes.push(change);
    return others.saved;
  }
  const changes = [change];
  const saved = onEducation(() =>
    save(async () => {
      waiting.delete(box);
      for (const make of changes) await make();
      await saveNow(box);
    }),
  );
  waiting.set(box, { changes, saved });
  return saved;
}

export function education(parts: Parts): Widget[] {
  return schoolBoxes(parts.element).flatMap((box, index) => {
    const row = { list: 'education' as const, index };
    const own = (name: string, required = false): Parts => ({
      ...parts,
      id: `${parts.id}#${index}.${name}`,
      question: text(partLabel(box, name)) || parts.question,
      section: parts.question,
      required,
      element: (partLabel(box, name)?.parentElement as HTMLElement | null) ?? box,
    });
    const widgets: Widget[] = [];

    const school = box.querySelector<HTMLInputElement>('input[role=combobox]');
    if (school)
      widgets.push({
        field: field(own('school', parts.required), 'text', { meaning: 'school', row }),
        read: () => (school.value === '' ? [] : [school.value]),
        async set(answer, _resume, again) {
          if (answer.kind !== 'text') return 'refused';
          if (!again && matches(school.value, answer.text)) return 'saved';
          const named = (labels: string[]) => {
            const at = labels.findIndex((label) => matches(label, answer.text));
            return at < 0 ? null : at;
          };
          return onEducation(() => search(school, [answer.text], named, () => saveNow(box)));
        },
      });

    for (const [name, meaning] of [
      ['degree', 'degree'],
      ['major', 'field_of_study'],
    ] as const) {
      const input = part(box, name);
      if (!input) continue;
      widgets.push({
        field: field(own(name), 'text', { meaning, row }),
        read: () => (input.value === '' ? [] : [input.value]),
        set: async (answer, _resume, again) => {
          if (answer.kind !== 'text') return 'refused';
          if (!again && input.value === answer.text) return 'saved';
          return saveSchool(box, () => type(input, answer.text));
        },
      });
    }

    for (const [name, meaning] of [
      ['startDate', 'start_date'],
      ['endDate', 'end_date'],
    ] as const) {
      const selects = () => [
        ...(partLabel(box, name)?.parentElement?.querySelectorAll('select') ?? []),
      ];
      const [month, year] = selects();
      if (!month || !year || year.disabled) continue;
      widgets.push({
        field: field(own(name), 'date', { meaning, row }),
        read: () =>
          year.value === '' ? [] : [`${text(month.selectedOptions[0])} ${year.value}`.trim()],
        async set(answer) {
          const [, y, m] = (answer.kind === 'date' && /^(\d{4})-(\d{2})/.exec(answer.date)) || [];
          if (!y) return 'refused';
          const has = (select: HTMLSelectElement, value: string) =>
            [...select.options].some((o) => o.value === value && !o.disabled);
          if (!has(year, y) || !has(month, String(Number(m)))) return 'no_option';
          const outcome = await saveSchool(box, async () => {
            // Year first: choosing one fills the other with today's.
            await choose(year, y);
            await choose(month, String(Number(m)));
          });
          const kept = year.value === y && Number(month.value) === Number(m);
          return outcome === 'saved' && !kept ? 'refused' : outcome;
        },
      });
    }

    const current = part(box, 'isCurrent');
    if (current)
      widgets.push({
        field: field(own('isCurrent'), 'yes_no', {
          meaning: 'is_current',
          row,
          options: ['Yes', 'No'],
        }),
        read: () => (current.checked ? ['Yes'] : []),
        async set(answer, _resume, again) {
          const checked =
            answer.kind === 'checked' ? answer.checked : matches('yes', wanted(answer)?.[0]);
          if (!again && current.checked === checked) return 'saved';
          return saveSchool(box, async () => {
            if (current.checked !== checked) current.click();
            await turn();
          });
        },
      });
    return widgets;
  });
}
