// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { general } from '../sites/general';
import { addBrowserParts } from '../sites/general/browser-parts';
import { ask, openPage } from '../sites/open-page';
import type { Answers } from './answer';
import { type FillOptions, fillPage } from './fill-page';
import { LEFT, LEFT_REQUIRED, clearHighlights } from './highlight';
import type { Answer, Field, PageResult, ResumeFile, Site } from './types';

const resume: ResumeFile = {
  fileName: 'Sam_Example.pdf',
  bytes: new TextEncoder().encode('%PDF-1.4'),
};
const text = (value: string): Answer => ({ kind: 'text', text: value });
const pick = (...options: string[]): Answer => ({ kind: 'options', options });
const CV: Answer = { kind: 'resume' };

/** Answers by how the question starts; every other question is left. */
const knowing = (known: Record<string, Answer>): Answers => ({
  needsOptions: () => false,
  rowCounts: () => ({ work: 0, education: 0 }),
  answerFor: ({ question }) => {
    const words = Object.keys(known).find((start) => question.startsWith(start));
    return words === undefined ? null : { answer: known[words]!, source: 'profile' };
  },
});

const BREEZY = {
  'Upload Resume': CV,
  'Full Name': text('Sam Example'),
  'Email Address': text('sam.example@example.com'),
  'Are you eligible to work': pick('Yes'),
  'Are you currently a student': pick('No'),
};

const PLAN = {} as Parameters<typeof fillPage>[1];
const run = (known: Record<string, Answer>, more: Partial<FillOptions> = {}) =>
  fillPage(general, PLAN, resume, {
    signal: AbortSignal.timeout(20_000),
    now: Date.now,
    answers: knowing(known),
    ...more,
  });
const held = (words: string) => general.read(ask(general, words));
const left = (result: PageResult) => result.needsYou.map((need) => need.question);
const box = (words: string) => ask(general, words).element as HTMLInputElement;

beforeAll(addBrowserParts);
beforeEach(() => openPage('general', 'breezy'));
afterEach(() => {
  clearHighlights(document);
  vi.restoreAllMocks();
});

describe('a page is filled', () => {
  it('what has an answer is set, and the rest is left for the user, required first', async () => {
    const result = await run(BREEZY);
    expect(held('Full Name')).toEqual(['Sam Example']);
    expect(held('Are you currently a student')).toEqual(['No']);
    expect(held('Upload Resume')).toEqual(['Sam_Example.pdf']);
    expect(result).toMatchObject({ page: 'form', filled: 5, total: 8, hasNext: false });
    expect(result.needsYou.map((need) => [need.question, need.required])).toEqual([
      ['What was your undergraduate GPA?', true],
      ['Cover Letter', false],
      ['What is your Beli username?', false],
    ]);
    expect(result.questions).toHaveLength(8);
  });

  it('never focuses a field, and never clicks a button', async () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    const clicked: Element[] = [];
    document.addEventListener('click', (event) => {
      if ((event.target as Element).closest('button, [type="submit"], a'))
        clicked.push(event.target as Element);
    });
    const keys = vi.fn();
    for (const name of ['keydown', 'keypress', 'keyup']) document.addEventListener(name, keys);
    await run(BREEZY);
    expect(focus).not.toHaveBeenCalled();
    expect(keys).not.toHaveBeenCalled();
    expect(clicked).toEqual([]);
  });

  it('a value that was there before stays, whatever our answer is, and counts as filled', async () => {
    box('Full Name').value = 'Sam A. Example';
    const result = await run(BREEZY);
    expect(held('Full Name')).toEqual(['Sam A. Example']);
    expect(result.filled).toBe(5);
    expect(left(result)).not.toContain('Full Name');
  });

  it('a question only the user may answer is never filled, even when there is an answer', async () => {
    openPage('general', 'pinpoint');
    const result = await run({ 'Allow us to process': { kind: 'checked', checked: true } });
    expect(held('Allow us to process')).toEqual([]);
    expect(left(result)).toContain('Allow us to process your personal information.');
  });

  it('a question that an answer brings up is filled too', async () => {
    const answered = box('Full Name');
    answered.addEventListener('change', () => {
      const more = document.createElement('div');
      more.innerHTML = '<label for="pronoun">Pronouns</label><input id="pronoun" name="pronouns">';
      box('What is your Beli username').parentElement!.append(more);
    });
    const result = await run({ ...BREEZY, Pronouns: text('they/them') });
    expect(held('Pronouns')).toEqual(['they/them']);
    expect(result.total).toBe(9);
  });

  it('in a hidden tab, questions that the page’s slowed timers bring late are filled too', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const late = document.createElement('div');
    late.innerHTML = '<label for="pronoun">Pronouns</label><input id="pronoun" name="pronouns">';
    // Without the CV, whose upload takes a moment of its own.
    const { 'Upload Resume': _, ...quick } = BREEZY;
    const form = document.querySelector('form')!;
    // Right after the last answer of the page as it was.
    box('Are you currently a student').addEventListener('change', () =>
      setTimeout(() => form.append(late), 200),
    );
    const result = await run({ ...quick, Pronouns: text('they/them') });
    expect(held('Pronouns')).toEqual(['they/them']);
    expect(result.total).toBe(9);
  });

  it('a field the page empties at first is set once more', async () => {
    const name = box('Full Name');
    let times = 0;
    name.addEventListener('change', () => {
      times += 1;
      if (times === 1) name.value = '';
    });
    const result = await run(BREEZY);
    expect(held('Full Name')).toEqual(['Sam Example']);
    expect(left(result)).not.toContain('Full Name');
  });

  it('a field the page never accepts is tried twice, then left for the user', async () => {
    const name = box('Full Name');
    const times = vi.fn(() => (name.value = ''));
    name.addEventListener('change', times);
    const result = await run(BREEZY);
    expect(times).toHaveBeenCalledTimes(2);
    expect(left(result)).toContain('Full Name');
  });

  it('an answer that the page overwrites later is set again', async () => {
    const name = box('Full Name');
    box('What was your undergraduate GPA').addEventListener(
      'change',
      () => (name.value = 'SAM EXAMPLE CV'),
      { once: true },
    );
    await run({ ...BREEZY, 'What was your undergraduate': text('3.5') });
    expect(held('Full Name')).toEqual(['Sam Example']);
  });

  it('one field that breaks does not stop the others', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const broken = knowing(BREEZY);
    const result = await run(BREEZY, {
      answers: {
        ...broken,
        answerFor: (field, ...rest) => {
          if (field.question === 'Full Name') throw new Error('no such rule');
          return broken.answerFor(field, ...rest);
        },
      },
    });
    expect(left(result)).toContain('Full Name');
    expect(held('Email Address')).toEqual(['sam.example@example.com']);
  });

  it('no answer is taken for set when the page shows another one', async () => {
    const name = box('Full Name');
    name.addEventListener('change', () => (name.value = 'Someone Else'));
    expect(left(await run(BREEZY))).toContain('Full Name');
  });
});

it('the options of a list that shows them only once opened are told with the question', async () => {
  const opened: string[] = [];
  const closed: Site = {
    ...general,
    fields: () => general.fields().map((field) => ({ ...field, options: [] })),
    options: async ({ question, id }) => {
      opened.push(question);
      return general.fields().find((field) => field.id === id)!.options;
    },
  };
  const result = await fillPage(closed, PLAN, resume, {
    signal: AbortSignal.timeout(20_000),
    now: Date.now,
    answers: {
      ...knowing({}),
      needsOptions: (field) => field.question.startsWith('Are you'),
    },
  });
  const told = Object.fromEntries(result.questions.map((q) => [q.question, q.options]));
  expect(opened.length).toBeGreaterThan(0);
  for (const question of opened) expect(told[question]).toEqual(['Yes', 'No']);
});

describe('where the page is scrolled to', () => {
  /** Answering the last question moves the page, as a list that opens on a real form does. */
  const moves = () => {
    const at = { y: 120 };
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => at.y);
    vi.spyOn(window, 'scrollTo').mockImplementation(((to: ScrollToOptions) => {
      at.y = to.top!;
    }) as typeof window.scrollTo);
    box('Are you currently a student').addEventListener('change', () => (at.y = 2400));
    return at;
  };

  it('is where it was before the fill', async () => {
    const at = moves();
    await run(BREEZY);
    expect(at.y).toBe(120);
  });

  it('is left alone once the user scrolled', async () => {
    const at = moves();
    box('Email Address').addEventListener('change', () =>
      document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true })),
    );
    await run(BREEZY);
    expect(at.y).toBe(2400);
  });
});

describe('while a page is filled', () => {
  it('a submit is stopped, and free again afterwards', async () => {
    const form = document.querySelector('form')!;
    const sent = vi.fn((event: Event) => event.preventDefault());
    form.addEventListener('submit', sent);
    box('Email Address').addEventListener('change', () => form.requestSubmit());
    await run(BREEZY);
    expect(sent).not.toHaveBeenCalled();
    form.requestSubmit();
    expect(sent).toHaveBeenCalledOnce();
  });

  it('other fields are filled while the CV uploads', async () => {
    const file = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const spinner = Object.assign(document.createElement('i'), { className: 'spinner' });
    const order: string[] = [];
    file.addEventListener('change', () => {
      file.after(spinner);
      setTimeout(() => {
        spinner.remove();
        order.push('uploaded');
      }, 150);
    });
    box('Email Address').addEventListener('change', () => order.push('email'));
    const result = await run(BREEZY);
    expect(order).toEqual(['email', 'uploaded']);
    expect(left(result)).not.toContain('Upload Resume');
  });

  it('ended early, it tells what was done and gives the form back', async () => {
    const stop = new AbortController();
    box('Email Address').addEventListener('change', () => stop.abort());
    const form = document.querySelector('form')!;
    const result = await run(BREEZY, { signal: stop.signal });
    expect(held('Full Name')).toEqual(['Sam Example']);
    expect(held('Are you currently a student')).toEqual([]);
    expect(left(result)).toContain('Are you currently a student?');
    const sent = vi.fn((event: Event) => event.preventDefault());
    form.addEventListener('submit', sent);
    form.requestSubmit();
    expect(sent).toHaveBeenCalledOnce();
  });

  it('progress is told after each field', async () => {
    const seen: number[] = [];
    await run(BREEZY, { onProgress: (page) => seen.push(page.filled) });
    expect(seen.length).toBe(8);
    expect(seen.at(-1)).toBeGreaterThanOrEqual(4);
  });
});

describe('fields are filled side by side only on a site that says it takes them so', () => {
  /** A site of three questions that notes how many fills run at once. */
  const site = (overlaps: Site['overlaps']) => {
    let running = 0;
    const most = { atOnce: 0 };
    const values = new Map<string, string>();
    const field = (id: string): Field => ({
      id,
      question: id,
      kind: 'text',
      required: true,
      options: [],
      meaning: null,
      row: null,
      section: null,
      userOnly: false,
      element: document.createElement('input'),
    });
    const fields = ['One', 'Two', 'Three', 'Last'].map(field);
    const done: string[] = [];
    const three: Site = {
      ...general,
      name: 'three',
      ...(overlaps !== undefined && { overlaps }),
      ready: () => Promise.resolve('form'),
      fields: () => fields,
      read: ({ id }) => (values.has(id) ? [values.get(id)!] : []),
      order: ({ id }) => (id === 'Last' ? 1 : 0),
      next: () => null,
      fill: async ({ id }, answer) => {
        running += 1;
        most.atOnce = Math.max(most.atOnce, running);
        await new Promise((resolve) => setTimeout(resolve, 10));
        if (answer.kind === 'text') values.set(id, answer.text);
        running -= 1;
        done.push(id);
        return { ok: true };
      },
    };
    return { three, most, done };
  };
  const all = Object.fromEntries(['One', 'Two', 'Three', 'Last'].map((id) => [id, text('x')]));
  const options = () => ({
    signal: AbortSignal.timeout(5000),
    now: Date.now,
    answers: knowing(all),
  });

  it('together, but a later order still waits', async () => {
    const { three, most, done } = site(true);
    expect(await fillPage(three, PLAN, resume, options())).toMatchObject({ filled: 4, total: 4 });
    expect(most.atOnce).toBe(3);
    expect(done.at(-1)).toBe('Last');
  });

  it('only the fields it names, beside the others one at a time', async () => {
    const { three, most, done } = site(({ id }) => id === 'One');
    expect(await fillPage(three, PLAN, resume, options())).toMatchObject({ filled: 4, total: 4 });
    expect(most.atOnce).toBe(2);
    expect(done.at(-1)).toBe('Last');
  });

  it('one at a time otherwise', async () => {
    const { three, most } = site(undefined);
    expect(await fillPage(three, PLAN, resume, options())).toMatchObject({ filled: 4, total: 4 });
    expect(most.atOnce).toBe(1);
  });
});

describe('what is left is marked', () => {
  it('the questions left are marked, required ones more, and no others', async () => {
    await run(BREEZY);
    const marked = [...document.querySelectorAll(`.${LEFT}`)];
    expect(marked).toHaveLength(3);
    expect(marked.filter((element) => element.matches(`.${LEFT_REQUIRED}`))).toEqual([
      box('What was your undergraduate GPA'),
    ]);
  });

  it('a mark goes once the question is answered, and the style with the last one', async () => {
    await run(BREEZY);
    for (const words of ['What was your undergraduate', 'Cover Letter', 'What is your Beli']) {
      const field = box(words);
      field.value = 'answered by hand';
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await vi.waitFor(() => expect(field.matches(`.${LEFT}`)).toBe(false), { timeout: 10_000 });
    }
    expect(document.querySelector('#jobfily-style')).toBeNull();
  });

  it('clearing leaves the page as it was', async () => {
    await run({});
    expect(document.querySelectorAll(`.${LEFT}`)).toHaveLength(8);
    clearHighlights(document);
    expect(document.querySelector('[class*="jobfily"], [id*="jobfily"]')).toBeNull();
  });
});

it('what the user typed stays when the page draws its box anew', async () => {
  // Only a real hand makes trusted events, so the listener is told of one directly.
  const listen = vi.spyOn(document, 'addEventListener');
  const touch = (target: Element) => {
    const heard = listen.mock.calls.findLast(([name]) => name === 'keydown')![1];
    (heard as (event: object) => void)({ isTrusted: true, target });
  };
  box('What was your undergraduate GPA').addEventListener('change', () => {
    const name = box('Full Name');
    touch(name);
    const anew = name.cloneNode() as HTMLInputElement;
    anew.value = 'Samantha Example';
    name.replaceWith(anew);
  });
  const result = await run({ ...BREEZY, 'What was your undergraduate': text('3.5') });
  expect(held('Full Name')).toEqual(['Samantha Example']);
  expect(left(result)).not.toContain('Full Name');
});

it('a page that is followed by another is filled and left there: the user presses Next', async () => {
  openPage('general', 'jobvite-page-1');
  const clicked = vi.fn();
  document.addEventListener('click', clicked);
  const result = await run({ 'First Name': text('Sam'), 'Last Name': text('Example') });
  document.removeEventListener('click', clicked);
  expect(held('First Name')).toEqual(['Sam']);
  expect(result.hasNext).toBe(true);
  expect(clicked).not.toHaveBeenCalled();
});

it('a form that went away while it was filled is not called filled', async () => {
  box('Are you currently a student').addEventListener('change', () =>
    document.querySelector('form')!.remove(),
  );
  expect(await run(BREEZY)).toMatchObject({ page: 'no_form', filled: 0, total: 0 });
});

it('a page that is no form is said as it is, and nothing is touched', async () => {
  openPage('general', 'jazzhr-closed');
  const before = document.body.innerHTML;
  expect(await run(BREEZY)).toMatchObject({
    page: 'job_closed',
    filled: 0,
    total: 0,
    needsYou: [],
  });
  expect(document.body.innerHTML).toBe(before);
});
