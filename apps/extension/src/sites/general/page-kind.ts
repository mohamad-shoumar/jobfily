import type { PageKind } from '../../form/types';
import { isBotCheck } from './captcha';
import { fileMeaning, meaningOf } from './meaning';
import { nearbyLabel, tiedLabel } from './labels';
import { drawn, inSight, textOf } from './visible';

/** What a page is: the form to fill among its forms, or what stands in its place. */

const BOXES = 'input:not([type="hidden"]), select, textarea, [role="combobox"]';
const APPLIES =
  /\bappl(?:y|ication|icant)s?\b|candida(?:te|cy|ture|tura|tar)|bewerb|postul|solicitud|sollicit/i;
const OTHER =
  /search|filter|log-?in|sign-?in|newsletter|subscri|cookie|consent[-_]|auto_join|job-?alert|talent-?community/i;

/** Splits "jobApplicationForm" and "application_form" into words. */
const spaced = (text: string) => text.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');

const STEP_OF =
  /\b(?:step|schritt|étape|etape|paso|passo|stap|steg|krok)\s*\d{1,2}\s*(?:of|\/|von|sur|de|di|van|av|z)\s*\d{1,2}\b/i;
/** Whether the form is one of several steps. It says nothing about what its buttons do. */
const hasSteps = (form: Element) =>
  STEP_OF.test(textOf(form.closest('main, [role="main"], [role="dialog"]') ?? document.body)) ||
  [...document.querySelectorAll('[aria-current="step"]')].some(drawn);

function saysOfItself(form: Element): string {
  const names = ['id', 'name', 'aria-label', 'class', 'action', 'data-testid'];
  return names.map((name) => form.getAttribute(name) ?? '').join(' ');
}

/**
 * How much a form looks like a job application; null when it is something else. A form counts only
 * with a sign of its own (a CV box, its name, its steps, the page’s address): a contact
 * form asks for a name and an email too.
 */
function score(form: Element): number | null {
  const boxes = [...form.querySelectorAll<HTMLElement>(BOXES)];
  const files = boxes.filter(
    (box): box is HTMLInputElement => box instanceof HTMLInputElement && box.type === 'file',
  );
  const shown = boxes.filter((box) => drawn(box));
  if (shown.length === 0 && files.length === 0) return null;
  const itself = saysOfItself(form);
  if (form.matches('[role="search"]') || shown.every((box) => box.matches('[type="search"]')))
    return null;
  const resume = files.some((box) => {
    const label = tiedLabel(box) ?? nearbyLabel(box, form);
    return fileMeaning(box, label?.text ?? '') === 'resume';
  });
  if (OTHER.test(itself) && !resume) return null;
  const address = `${location.pathname} ${document.title}`;
  const signs =
    Number(resume) * 4 +
    Number(APPLIES.test(spaced(itself))) * 3 +
    Number(APPLIES.test(spaced(address))) * 2 +
    Number(hasSteps(form)) * 2;
  if (signs === 0) return null;
  const meanings = new Set(shown.filter((box) => inSight(box)).map((box) => meaningOf(box, '')));
  const asks = ['email', 'phone', 'first_name', 'full_name'].filter((meaning) =>
    meanings.has(meaning as never),
  ).length;
  return signs + asks + Number(shown.length >= 5) * 2 + Number(files.length > 0);
}

const ENOUGH = 4;

/** The job application form of the page, or null. */
export function applicationForm(): Element | null {
  let best: { form: Element; score: number } | null = null;
  const groups: Element[] = [...document.querySelectorAll('form')];
  const loose = looseBoxes();
  if (loose) groups.push(loose);
  for (const form of groups) {
    const points = score(form);
    if (points !== null && points >= ENOUGH && points > (best?.score ?? 0))
      best = { form, score: points };
  }
  return best?.form ?? null;
}

/** What holds the boxes outside any form element: some sites use none. */
function looseBoxes(): Element | null {
  const boxes = [...document.querySelectorAll(BOXES)].filter(
    (box) => !box.closest('form, header, footer, nav, aside, dialog:not([open])') && drawn(box),
  );
  let area = boxes[0]?.parentElement ?? null;
  while (area && !boxes.every((box) => area!.contains(box))) area = area.parentElement;
  return boxes.length > 1 ? area : null;
}

const JOB = '(?:job|position|role|vacancy|posting|opening|opportunity|listing|requisition)';
const CLOSED = [
  /\bno longer (?:accepting|taking) (?:new )?(?:applications|applicants|candidates)/i,
  /\bnot (?:currently )?accepting (?:new )?applications/i,
  new RegExp(
    `\\b(?:this|the|that) (?:\\w+ )?${JOB}(?: (?:you|that)\\b[^.!?]{0,50}?)? (?:is|has been|has|was) (?:now |already |currently |since )?(?:no longer |closed|filled|expired|removed|unpublished|put on hold|not available|unavailable)`,
    'i',
  ),
  /\bhiring for this (?:position|role|job) has been/i,
  /\b(?:applications|the application period) (?:are|is|have|has) (?:now |been )*closed\b/i,
  /\bstelle (?:ist|wurde) (?:leider )?(?:nicht mehr|bereits besetzt|geschlossen)/i,
  /\b(?:offre|poste) (?:n.est plus|a été pourvue?|est pourvue?|a expiré|est expirée)/i,
  /\b(?:oferta|vacante|puesto) (?:ya no está|ha sido cerrada|ha caducado|se ha cerrado)/i,
  /\b(?:offerta|posizione) (?:non è più|è scaduta|è chiusa)/i,
  /\bvacature is (?:niet meer|gesloten|vervuld|verlopen)/i,
];
const SENT = [
  /\bthank(?:s| you)(?: very much| so much)? for (?:applying|your application|submitting your application|sending (?:us )?your application)/i,
  /\byour application (?:has been|was|is) (?:successfully )?(?:submitted|received|sent)\b/i,
  /\bapplication (?:successfully )?submitted(?: successfully)?\b/i,
  /\bwe(?:'ve| have) received your application\b/i,
  /\b(?:danke|vielen dank) für (?:deine|ihre) bewerbung\b/i,
  /\bmerci (?:d.avoir postulé|pour votre candidature)\b/i,
  /\bcandidature a (?:bien )?été (?:envoyée|reçue|transmise)/i,
  /\bgracias por (?:postular|aplicar|tu solicitud|su solicitud|tu candidatura)/i,
  /\bgrazie per (?:esserti candidat|la tua candidatura)/i,
  /\bbedankt voor (?:je|uw) sollicitatie\b/i,
];
/** "If this job is no longer available, ..." says nothing about now. */
const MAYBE =
  /\b(?:if|when|once|until|unless|after|before|should|will|may|falls|wenn|sobald|si|lorsque|cuando|quando|wanneer)\b/i;

const says = (words: string, patterns: RegExp[]) =>
  words
    .split(/(?<=[.!?])\s+|\n/)
    .some(
      (sentence) => !MAYBE.test(sentence) && patterns.some((pattern) => pattern.test(sentence)),
    );

const pageWords = () => {
  const lines = [...document.body.querySelectorAll('h1, h2, h3, h4, p, li, div, span, td, strong')]
    .filter((element) =>
      [...element.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && /\S/.test(node.nodeValue ?? ''),
      ),
    )
    .filter(drawn)
    .map((element) => textOf(element));
  return [...new Set(lines)].join('\n');
};

/** Whether the page says an application was sent. Only a page without a form to fill can. */
export function saysSubmitted(): boolean {
  return applicationForm() === null && says(pageWords(), SENT);
}

/** What a page without an application form is. Unsure is no_form: a wrong guess misleads. */
export function kindWithoutForm(): Exclude<PageKind, 'form'> {
  const words = pageWords();
  if (isBotCheck(words)) return 'bot_check';
  if (says(words, SENT)) return 'submitted';
  if (says(words, CLOSED)) return 'job_closed';
  const password = [...document.querySelectorAll('input[type="password"]')].some(drawn);
  return password ? 'sign_in' : 'no_form';
}
