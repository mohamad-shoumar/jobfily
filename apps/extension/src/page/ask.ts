import { WENT_THROUGH } from '../fill/words';
import { button, el } from './dom';

/** "Did it go through?", in the bar and on the options page. */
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
export const ASK_STYLES = `
.buttons { display: flex; flex-wrap: wrap; gap: .5em; margin: .5em 0 0; }
`;
