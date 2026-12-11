// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { general } from '../sites/general';
import { addBrowserParts } from '../sites/general/browser-parts';
import { ask, openPage } from '../sites/open-page';
import type { Answers } from './answer';
import type { PageResult } from './types';
import { nextStep, pageKey, walkForm } from './walk';

const page = (change: Partial<PageResult> = {}): PageResult => ({
  page: 'form',
  filled: 1,
  total: 1,
  needsYou: [],
  questions: [{ question: 'Email', kind: 'text', required: true, options: [] }],
  hasNext: true,
  steps: [],
  ...change,
});
const button = (html: string) => {
  const around = document.createElement('div');
  around.innerHTML = html;
  return around.firstElementChild as HTMLElement;
};
const next = button('<button type="button">Next</button>');
const need = (required: boolean) => ({ id: 'a', question: 'A', required });

describe('what comes after a page', () => {
  it('the next page, when nothing required is left', () => {
    expect(nextStep(page(), next, [])).toEqual({ go: 'next', button: next });
    expect(nextStep(page({ needsYou: [need(false)] }), next, [])).toMatchObject({ go: 'next' });
  });

  it('the user, when a required question is left', () => {
    const result = page({ needsYou: [need(true), need(false)] });
    expect(nextStep(result, next, [])).toEqual({ go: 'user' });
    expect(nextStep(result, null, [])).toEqual({ go: 'user' });
  });

  it('a review on the last or only page', () => {
    expect(nextStep(page(), null, [])).toEqual({ go: 'review' });
    expect(nextStep(page(), null, ['another page'])).toEqual({ go: 'review' });
  });

  it.each([
    '<button type="button">Submit application</button>',
    '<button>Next: send application</button>',
    '<button data-testid="apply-next">Next</button>',
  ])('a review, never a press, when the button could submit: %s', (html) => {
    expect(nextStep(page(), button(html), [])).toEqual({ go: 'review' });
  });

  it('the user, when Next is disabled', () => {
    expect(nextStep(page(), button('<button disabled>Next</button>'), [])).toEqual({ go: 'user' });
    const aria = button('<button aria-disabled="true">Next</button>');
    expect(nextStep(page(), aria, [])).toEqual({ go: 'user' });
  });

  it('the user, when Next led back to a page already walked, or there is no end to them', () => {
    expect(nextStep(page(), next, [pageKey(page())])).toEqual({ go: 'user' });
    const many = Array.from({ length: 12 }, (_, at) => `page ${at}`);
    expect(nextStep(page(), next, many)).toEqual({ go: 'user' });
  });

  it.each(['job_closed', 'sign_in', 'bot_check', 'submitted', 'no_form'] as const)(
    'a stop on a page that is no form: %s',
    (kind) => {
      expect(nextStep(page({ page: kind }), null, [])).toEqual({ go: 'stop', page: kind });
    },
  );

  it('a review on a page without questions after the form’s pages', () => {
    expect(nextStep(page({ page: 'no_form' }), null, ['page 1'])).toEqual({ go: 'review' });
  });
});

describe('a walk through a Jobvite form of three pages', () => {
  const pages = ['jobvite-page-1', 'jobvite-page-2', 'jobvite-page-3'];
  let pressed: string[];

  /** Shows a page, whose Next shows the one after it: what the site's own script does. */
  const show = (at: number) => {
    openPage('general', pages[at]!);
    document.addEventListener('click', clicked);
  };
  const clicked = (event: Event) => {
    const words = (event.target as Element).closest('button')?.textContent?.trim() ?? '';
    if (words === '') return;
    pressed.push(words.split(/\s/)[0]!);
    if (words.startsWith('Next')) {
      const at = pages.findIndex((name) => document.title && shown(name));
      show(at + 1);
    }
  };
  const FIRST: Record<string, string> = {
    'jobvite-page-1': 'First Name',
    'jobvite-page-2': 'Choose One',
    'jobvite-page-3': 'Address 1',
  };
  const shown = (name: string) => general.fields().some((field) => field.question === FIRST[name]);

  /** Something for every question but `except`. */
  const answering = (except = 'nothing'): Answers => ({
    needsOptions: () => false,
    rowCounts: () => ({ work: 0, education: 0 }),
    answerFor: ({ question, kind, options }) => {
      if (question.startsWith(except)) return null;
      if (kind === 'file') return { answer: { kind: 'resume' }, source: 'resume' };
      if (options.length > 0)
        return { answer: { kind: 'options', options: [options[0]!] }, source: 'saved' };
      return { answer: { kind: 'text', text: 'Something' }, source: 'saved' };
    },
  });
  const walk = async (answers: Answers) => {
    const told: [boolean, string[]][] = [];
    await walkForm(
      general,
      {} as Parameters<typeof walkForm>[1],
      { fileName: 'Sam_Example.pdf', bytes: new Uint8Array([37]) },
      {
        signal: AbortSignal.timeout(20_000),
        progress: () => undefined,
        page: async (result, goingOn) => {
          told.push([goingOn, result.needsYou.filter((n) => n.required).map((n) => n.question)]);
        },
      },
      { now: Date.now, answers },
    );
    return told;
  };

  beforeAll(addBrowserParts);
  beforeEach(() => {
    pressed = [];
    document.removeEventListener('click', clicked);
    show(0);
  });

  it('goes on to the page that needs the user, and from there to the last, which it never sends', async () => {
    expect(await walk(answering())).toEqual([
      [true, []],
      [false, ["Today's Date"]],
    ]);
    expect(pressed).toEqual(['Next']);
    (ask(general, "Today's Date").element as HTMLInputElement).value = '2026-12-11';
    expect(await walk(answering())).toEqual([
      [true, []],
      [false, []],
    ]);
    expect(shown('jobvite-page-3')).toBe(true);
    expect(general.submit()?.textContent).toContain('Send Application');
    expect(pressed).toEqual(['Next', 'Next']);
  });

  it('stays on a page with a required question left', async () => {
    expect(await walk(answering('Last Name'))).toEqual([[false, ['Last Name']]]);
    expect(pressed).toEqual([]);
  });

  it('stops for the user when the site does not let it past the page', async () => {
    document.removeEventListener('click', clicked);
    const refused = vi.fn(() => {
      ask(general, 'Email').element.setAttribute('aria-invalid', 'true');
    });
    general.next()!.addEventListener('click', refused);
    expect(await walk(answering())).toEqual([
      [true, []],
      [false, []],
    ]);
    expect(refused).toHaveBeenCalledOnce();
  });
});
