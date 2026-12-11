import type { Typed } from '../fill/stored';
import { offerTitle, WENT_THROUGH } from '../fill/words';
import { button, el } from './dom';

/**
 * "Save 3 new answers to Jobfily?": each answer in full, ticked, in one of two groups. An answer
 * about this company cannot go to "all jobs". `change` gets the list after every tick or move.
 */
export function offerView(
  typed: Typed[],
  company: string,
  on: { change(typed: Typed[]): void; save(): void; dismiss(): void },
): HTMLElement {
  const replace = (old: Typed, by: Typed) => on.change(typed.map((t) => (t === old ? by : t)));
  const row = (t: Typed) => {
    const tick = el('input', { type: 'checkbox', checked: t.save });
    tick.dataset.key = `tick ${t.question}`;
    tick.addEventListener('change', (event) => {
      if (event.isTrusted) replace(t, { ...t, save: tick.checked });
    });
    const move = t.aboutCompany
      ? null
      : button(t.group === 'all' ? `Only for ${company}` : 'For all jobs', () =>
          replace(t, { ...t, group: t.group === 'all' ? 'company' : 'all' }),
        );
    if (move) {
      move.className = 'small';
      move.dataset.key = `move ${t.question}`;
      move.setAttribute('aria-label', `${move.textContent}: ${t.question}`);
    }
    return el(
      'li',
      {},
      el(
        'label',
        {},
        tick,
        el('span', {}, el('b', { textContent: t.question }), el('span', { textContent: t.answer })),
      ),
      move,
    );
  };
  const group = (name: string, rows: Typed[]) =>
    rows.length > 0 &&
    el('fieldset', {}, el('legend', { textContent: name }), el('ul', {}, ...rows.map(row)));

  const ticked = typed.filter((t) => t.save).length;
  const save = button(`Save ${ticked}`, on.save, 'main');
  save.setAttribute('aria-label', `Save ${ticked} ${ticked === 1 ? 'answer' : 'answers'}`);
  save.disabled = ticked === 0;
  const view = el(
    'section',
    { className: 'offer' },
    el('h2', { textContent: offerTitle(typed.length) }),
    group(
      'Save for all jobs',
      typed.filter((t) => t.group === 'all'),
    ),
    group(
      `Keep for ${company} only`,
      typed.filter((t) => t.group === 'company'),
    ),
    el('p', { className: 'buttons' }, save, button('Don’t save', on.dismiss)),
  );
  view.setAttribute('aria-label', 'New answers');
  return view;
}

export function askView(on: { yes(): void; no(): void }): HTMLElement {
  const view = el(
    'section',
    { className: 'ask' },
    el('h2', { textContent: WENT_THROUGH }),
    el('p', { className: 'buttons' }, button('Yes', on.yes, 'main'), button('No', on.no)),
  );
  view.setAttribute('aria-label', 'Your application');
  return view;
}

/** Looks shared by the bar and the options page. */
export const OFFER_STYLES = `
.offer fieldset { border: 0; margin: 0 0 .5em; padding: 0; min-width: 0; }
.offer legend { font-weight: 600; padding: 0; }
.offer ul { list-style: none; margin: 0; padding: 0; }
.offer li { padding: .35em 0; border-top: 1px solid var(--line); }
.offer label { display: flex; gap: .5em; align-items: flex-start; }
.offer label b { display: block; font-weight: 500; }
.offer label span span { display: block; color: var(--soft); white-space: pre-wrap; overflow-wrap: anywhere; max-height: 6em; overflow: auto; }
button.small { margin: .2em 0 0 1.6em; padding: 0; border: 0; background: none; color: var(--link); text-decoration: underline; font-size: .92em; }
.buttons { display: flex; flex-wrap: wrap; gap: .5em; margin: .5em 0 0; }
`;
