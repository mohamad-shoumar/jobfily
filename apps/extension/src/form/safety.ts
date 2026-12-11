/**
 * Jobfily never submits an application (ADR 007). Every click on a button goes through press(), which
 * refuses one that could submit, and one that goes on to another page: no page says for sure that
 * its Next does not send. While a form is being filled, a submit started by anything on the page is
 * stopped.
 */

/** Words of a button that sends an application, in the languages seen on job sites. */
const SUBMITS =
  /\b(?:submit|apply|send|finish|complete|done|bewerben|bewerbung|absenden|abschicken|senden|einreichen|envoyer|postuler|soumettre|terminer|enviar|solicitar|finalizar|candidatar|inviare|invia|candidati|verzenden|versturen|solliciteer|solliciteren|wyslij|aplikuj|skicka|ansok|ansog)\b/;

/** Words of a button that goes on to the next page: how it starts, as an only page's may too. */
const GOES_ON =
  /^(?:save (?:and |& )?)?(?:next|continue|proceed)\b|^(?:weiter|suivant|continuer|siguiente|continuar|seguinte|avanti|continua|volgende|doorgaan|dalej|nasta|neste|naeste)\b/;

const plain = (text: string) =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').replace(/ł/g, 'l').toLowerCase();

/** Everything a button says of itself: its text, value, label and title. */
function words(button: Element): string {
  const value = button instanceof HTMLInputElement ? button.value : '';
  const named = ['aria-label', 'title', 'data-testid', 'data-qa', 'id', 'name'].map(
    (name) => button.getAttribute(name) ?? '',
  );
  // "btn-submit" and "submitButton" count as words too.
  const codes = named.map((name) => name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' '));
  return plain([button.textContent ?? '', value, ...codes].join(' '));
}

/** Whether a button could send the application, judging by what it says. */
export function couldSubmit(button: Element): boolean {
  return SUBMITS.test(words(button));
}

/** Whether a button opens the form's next page, or could, judging by what it says. */
export function goesOn(button: Element): boolean {
  const value = button instanceof HTMLInputElement ? button.value : button.textContent;
  const text = value?.trim() || (button.getAttribute('aria-label') ?? '');
  return text.length <= 40 && GOES_ON.test(plain(text).replace(/\s+/g, ' ').trim());
}

export class RefusedToPress extends Error {
  override name = 'RefusedToPress';
}

/** Clicks a button, or throws when it could submit or go on. The only way the extension clicks one. */
export function press(button: HTMLElement): void {
  if (couldSubmit(button)) throw new RefusedToPress('a button that could submit the application');
  if (goesOn(button)) throw new RefusedToPress('a button that goes on to another page');
  button.click();
}

/** Stops every form submit on the page until the returned function is called. */
export function holdSubmits(page: Document): () => void {
  const stop = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  page.addEventListener('submit', stop, { capture: true });
  return () => page.removeEventListener('submit', stop, { capture: true });
}
