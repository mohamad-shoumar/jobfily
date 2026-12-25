import { drawn } from './visible';

/** The boxes that prove a visitor is a person. They are the user's: we only notice them. */

const WIDGETS = [
  '.g-recaptcha',
  '.h-captcha',
  '.cf-turnstile',
  '[data-sitekey]',
  'iframe[src*="/recaptcha/"]',
  'iframe[src*="hcaptcha.com"]',
  'iframe[src*="challenges.cloudflare.com"]',
].join(', ');
const ANSWERS =
  '[name="g-recaptcha-response"], [name="h-captcha-response"], [name="cf-turnstile-response"]';

/** Runs unseen, or shows only a badge: nothing for the user to do. */
const unseen = (widget: Element) =>
  widget.getAttribute('data-size') === 'invisible' ||
  widget.querySelector('[src*="size=invisible"]') !== null ||
  widget.matches('[src*="size=invisible"], [src*="bframe"]') ||
  widget.closest('.grecaptcha-badge, [data-size="invisible"]') !== null;

const sized = (widget: Element) => {
  if (document.documentElement.getBoundingClientRect().width === 0) return true;
  const box = widget.getBoundingClientRect();
  return box.width > 40 && box.height > 30;
};

/** A captcha that stands in the form for the user to tick. */
export function captchaOf(form: Element): { element: HTMLElement; read: () => string[] } | null {
  const widget = [...form.querySelectorAll<HTMLElement>(WIDGETS)].find(
    (element) => drawn(element) && !unseen(element) && sized(element),
  );
  if (!widget) return null;
  return {
    element: widget,
    read: () => {
      const answer = form.querySelector<HTMLInputElement>(ANSWERS)?.value ?? '';
      return answer === '' ? [] : ['done'];
    },
  };
}

/** A whole page that is a bot check, before the site shows anything. */
export function isBotCheck(words: string): boolean {
  if (document.querySelector('#challenge-form, #challenge-running, #challenge-stage') !== null)
    return true;
  if (document.querySelector('iframe[src*="captcha-delivery.com"], #px-captcha') !== null)
    return true;
  if (
    /^(?:just a moment|attention required|security check|verifying you are human)/i.test(
      document.title,
    )
  )
    return true;
  const asks =
    /verify (?:that )?you are (?:a )?human|verifying you are human|press (?:and|&) hold|confirm (?:that )?you are (?:not a robot|human)/i;
  return asks.test(words) && words.length < 1500;
}
