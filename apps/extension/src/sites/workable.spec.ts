// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Answer, Field, Site } from '../form/types';

/**
 * The adapter against real forms (__fixtures__/workable), with a stand-in for the site's script that
 * has the same habits: a date box that needs a key first, lists that exist only while open, and an
 * editor whose entry appears on the page, on top, once "Update" is pressed.
 */

let workable: Site;
let pressed: string[];

class FakeFiles {
  files: File[] = [];
  items = { add: (file: File) => this.files.push(file) };
}

const $ = <E extends HTMLElement = HTMLElement>(selector: string, from: ParentNode = document) =>
  from.querySelector<E>(selector);

function show(fixture: string) {
  const path = join(import.meta.dirname, `__fixtures__/workable/${fixture}.html`);
  document.open();
  document.write(readFileSync(path, 'utf8'));
  document.close();
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July'];
const month = (value: string) => `${MONTHS[Number(value.slice(0, 2)) - 1]} ${value.slice(3)}`;

/** What an entry looks like on the page. */
function entryHtml(editor: HTMLElement): string {
  const value = (name: string) => $<HTMLInputElement>(`[name="${name}"]`, editor)?.value ?? '';
  const now = $('#current', editor)?.getAttribute('aria-checked') === 'true';
  const from = value('start_date') && month(value('start_date'));
  const to = now ? 'Present' : value('end_date') && month(value('end_date'));
  const period = from && to ? `${from} - ${to}` : from || (to && `Until ${to}`);
  const dd = (name: string) =>
    value(name) &&
    `<dl><dt>${name}</dt><dd data-ui="${name}"><span>${value(name)}</span></dd></dl>`;
  return `<div data-ui="group" data-from="${value('start_date')}">${['title', 'company', 'summary'].map(dd).join('')}${
    period &&
    `<dl><dd data-ui="period"><span>${period}</span><span>(almost 2 years)</span></dd></dl>`
  }<a data-ui="edit-section" aria-label="Edit"></a></div>`;
}

function runTheSite() {
  const keyed = new Set<EventTarget>();
  const list = $('div[data-ui="experience"]');
  const openEditor = list && $('[data-ui="editor"]', list);
  const blank = openEditor?.cloneNode(true) as HTMLElement | undefined;
  openEditor?.closest('li')?.remove();
  for (const add of document.querySelectorAll('[data-ui="add-section"]'))
    add.removeAttribute('disabled');

  const menus = new Map<Element, Element>();
  for (const menu of document.querySelectorAll('[data-input-type="select"] [role=listbox]')) {
    const box = menu.closest<HTMLElement>('[data-input-type="select"]')!;
    menus.set(box, menu);
    menu.remove();
    box.dataset.open = 'false';
  }
  const shut = (box: HTMLElement) => {
    menus.get(box)?.remove();
    box.dataset.open = 'false';
  };

  document.addEventListener('keydown', (event) => {
    keyed.add(event.target!);
    const box = (event.target as HTMLElement).closest<HTMLElement>('[data-input-type="select"]');
    if (event.key === 'Tab' && box) shut(box);
  });
  // What is typed elsewhere as the editor closes is lost.
  let closing = false;
  document.addEventListener('input', (event) => {
    const box = event.target as HTMLInputElement;
    if (closing && !box.closest('[data-ui="editor"]')) box.value = '';
    if (/[MΜ]{2}/.test(box.placeholder) && !keyed.has(box)) box.value = '';
    if (box.hasAttribute('texts') && box.type === 'text')
      box.value = box.value.replace(/\D/g, '').replace(/\B(?=(\d{3})+$)/g, ',');
    if (box.type === 'tel') box.value = box.value.replace(/^\+44 ?/, '');
  });
  document.addEventListener('focusout', (event) => {
    const box = event.target as HTMLInputElement;
    if (box.type === 'tel') $('#phone_error')?.remove();
    if (box.type === 'tel' && /^7700/.test(box.value.replace(/\D/g, '')))
      box.closest('[data-ui="phone"]')!.insertAdjacentHTML('afterend', '<p id="phone_error">!</p>');
  });
  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    const select = target.closest<HTMLElement>('[data-input-type="select"]');
    const option = target.closest('[role=option]');
    if (select && option) {
      $<HTMLInputElement>('[role=combobox]', select)!.value = $(
        '[data-role="option-label"]',
        option as HTMLElement,
      )!.textContent!;
      shut(select);
    } else if (select) {
      select.append(menus.get(select)!);
      select.dataset.open = 'true';
    } else if (target.matches('input[type=radio], input[type=checkbox]')) {
      const group = target.closest('[role=radiogroup]');
      for (const r of group?.querySelectorAll('[role=radio]') ?? [])
        r.setAttribute('aria-checked', 'false');
      const shown = target.closest('[role=radio], [role=checkbox]')!;
      const was = shown.getAttribute('aria-checked') === 'true';
      setTimeout(() => shown.setAttribute('aria-checked', String(!was)));
    }
    const button = target.closest<HTMLElement>('[data-ui]')?.dataset.ui;
    if (!list || !button?.endsWith('-section')) return;
    pressed.push(button);
    if (button === 'save-section' || button === 'cancel-section') {
      closing = true;
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => {
        closing = false;
        port1.close();
      };
      port2.postMessage(null);
    }
    const items = $('ul', list) ?? list.appendChild(document.createElement('ul'));
    const item = document.createElement('li');
    if (button === 'add-section') {
      item.append(blank!.cloneNode(true));
      items.prepend(item);
    } else if (button === 'edit-section') {
      const old = target.closest('li')!;
      const kept = old.cloneNode(true) as HTMLElement;
      const text = (name: string) => $(`[data-ui="${name}"]`, kept)?.textContent ?? '';
      const from = $('[data-ui="group"]', old)!.dataset.from!;
      old.replaceChildren(blank!.cloneNode(true));
      for (const name of ['title', 'company', 'summary'])
        $<HTMLInputElement>(`[name="${name}"]`, old)!.value = text(name);
      $<HTMLInputElement>('[name="start_date"]', old)!.value = from;
    } else {
      const editor = $('[data-ui="editor"]', list)!;
      if (button === 'cancel-section') editor.closest('li')!.remove();
      else if ($<HTMLInputElement>('[name="title"]', editor)!.value === '')
        editor.insertAdjacentHTML('beforeend', '<p id="title_error">Required</p>');
      else editor.closest('li')!.innerHTML = entryHtml(editor);
    }
  });
  document.addEventListener('change', (event) => {
    const input = event.target as HTMLInputElement;
    if (input.type !== 'file') return;
    const name = (input.files as unknown as File[])[0]!.name;
    input.insertAdjacentHTML(
      'beforebegin',
      `<div data-id="filename"><span>${name}</span></div><a data-action="view"></a>`,
    );
  });
}

beforeEach(async () => {
  pressed = [];
  vi.resetModules();
  vi.stubGlobal('DataTransfer', FakeFiles);
  Object.defineProperty(HTMLInputElement.prototype, 'files', { writable: true, value: null });
  localStorage.clear();
  history.replaceState(null, '', '/example/j/3A88CA9155/apply/');
  ({ workable } = await import('./workable'));
});

const text = (value: string): Answer => ({ kind: 'text', text: value });
const options = (...names: string[]): Answer => ({ kind: 'options', options: names });
const about = (question: string | RegExp): Field => {
  const found = workable
    .fields()
    .find((f) =>
      typeof question === 'string' ? f.question === question : question.test(f.question),
    );
  if (!found) throw new Error(`no such question: ${question}`);
  return found;
};
const fill = (question: string | RegExp, answer: Answer) =>
  workable.fill(about(question), answer, {
    fileName: 'Sam_Example.pdf',
    bytes: new Uint8Array([37, 80, 68, 70]),
  });
const read = (question: string | RegExp) => workable.read(about(question));

describe('the questions of a form', () => {
  it('lists every question in page order, with its kind and whether it is required', () => {
    show('editor-open');
    expect(workable.fields().map((f) => [f.question.slice(0, 40), f.kind, f.required])).toEqual([
      ['First name', 'text', true],
      ['Last name', 'text', true],
      ['Email', 'text', true],
      ['Headline', 'text', false],
      ['Phone', 'text', false],
      ['Address', 'text', false],
      ['Photo', 'file', false],
      ['Summary', 'long_text', false],
      ['Resume', 'file', false],
      ['Cover letter', 'long_text', false],
      ['Are you legally authorized to work in Gre', 'yes_no', true].map((v) =>
        typeof v === 'string' ? v.slice(0, 40) : v,
      ),
      ['Are you fluent in Greek?', 'yes_no', true],
      ['I consent to the collection, processing ', 'multi_choice', true],
    ]);
  });

  it('tells dates, numbers, lists and groups of boxes apart', () => {
    show('dates-and-lists');
    expect(about(/completion Date/).kind).toBe('date');
    expect(about('Gender')).toMatchObject({ kind: 'choice', options: [] });
    expect(about(/What benefits/)).toMatchObject({ kind: 'multi_choice' });
    expect(about(/What benefits/).options).toContain('Life Insurance');
    show('choices');
    expect(about(/current salary/).kind).toBe('number');
    expect(about(/legally authorized/).options).toEqual(['YES', 'NO']);
    show('filled');
    expect(about(/Deutschkenntnisse/)).toMatchObject({
      kind: 'choice',
      options: ['Muttersprache', 'C2', 'C1', 'Darunter'],
    });
  });

  it('knows what the site itself says a field is, and the section', () => {
    show('editor-open');
    const meanings = workable.fields().flatMap((f) => f.meaning ?? []);
    expect(meanings).toEqual([
      'first_name',
      'last_name',
      'email',
      'phone',
      'location',
      'resume',
      'cover_letter',
    ]);
    expect(about('Email').section).toBe('Personal information');
  });

  it('leaves the privacy consent to the user', async () => {
    show('editor-open');
    expect(about(/^I consent/).userOnly).toBe(true);
    expect(await fill(/^I consent/, { kind: 'checked', checked: true })).toEqual({
      ok: false,
      why: 'refused',
    });
  });

  it('does not list the hidden boxes that catch the browser’s autofill', () => {
    show('editor-open');
    expect(workable.fields().map((f) => f.id)).not.toContain('postcode');
  });
});

describe('filling', () => {
  it('types texts, and refuses one that is too long for its box', async () => {
    show('choices');
    runTheSite();
    expect(await fill('First name', text('Sam'))).toEqual({ ok: true });
    expect(read('First name')).toEqual(['Sam']);
    expect(await fill('Last name', text('x'.repeat(128)))).toEqual({ ok: false, why: 'refused' });
    expect(read('Last name')).toEqual([]);
    expect(await fill(/current salary/, text('65 000'))).toEqual({ ok: true });
    expect(read(/current salary/)).toEqual(['65,000']);
    expect(await fill(/current salary/, text('about 65000'))).toMatchObject({ ok: false });
  });

  it('wants a phone number with its country, and one the site accepts', async () => {
    show('choices');
    runTheSite();
    expect(await fill('Phone', text('020 7946 0958'))).toEqual({ ok: false, why: 'refused' });
    expect(await fill('Phone', text('+44 20 7946 0958'))).toEqual({ ok: true });
    expect(read('Phone')).toEqual(['+44 20 7946 0958']);
    expect(await fill('Phone', text('+44 7700 900123'))).toEqual({ ok: false, why: 'refused' });
  });

  it('writes a date after the key the box waits for', async () => {
    show('dates-and-lists');
    runTheSite();
    expect(await fill(/completion Date/, { kind: 'date', date: '2020-06-01' })).toEqual({
      ok: true,
    });
    expect(read(/completion Date/)).toEqual(['06/01/2020']);
  });

  it('chooses yes or no, also when the page says it in another language', async () => {
    show('choices');
    runTheSite();
    expect(await fill(/legally authorized/, options('No'))).toEqual({ ok: true });
    expect(read(/legally authorized/)).toEqual(['NO']);
    for (const label of document.querySelectorAll('[id^="radio_label_"]'))
      if (label.textContent === 'YES') label.textContent = 'OUI';
    expect(await fill(/legally authorized/, { kind: 'checked', checked: true })).toEqual({
      ok: true,
    });
    expect(read(/legally authorized/)).toEqual(['OUI']);
  });

  it('ticks exactly the boxes of the answer', async () => {
    show('choices');
    runTheSite();
    const tools = /Which CI\/CD tools/;
    await fill(tools, options('GitHub Actions', 'Jenkins'));
    expect(read(tools)).toEqual(['GitHub Actions', 'Jenkins']);
    await fill(tools, options('Jenkins'));
    expect(read(tools)).toEqual(['Jenkins']);
    expect(await fill(tools, options('Jenkins', 'Bamboo'))).toEqual({
      ok: false,
      why: 'no_option',
    });
    expect(read(tools)).toEqual(['Jenkins']);
  });

  it('opens a list for its options, closes it, and picks from it', async () => {
    show('choices');
    runTheSite();
    const native = about('How would you rate your experience with React Native?');
    expect(await workable.options(native)).toEqual(['Beginner', 'Intermediate', 'Advanced']);
    expect(document.querySelector('[role=listbox] [data-role="option-label"]')).toBeNull();
    expect(await workable.fill(native, options('advanced'), null)).toEqual({ ok: true });
    expect(workable.read(native)).toEqual(['Advanced']);
    expect(await workable.fill(native, options('Expert'), null)).toEqual({
      ok: false,
      why: 'no_option',
    });
  });

  it('sends the CV where it is asked for, and never as the photo', async () => {
    show('editor-open');
    runTheSite();
    expect(await fill('Resume', { kind: 'resume' })).toEqual({ ok: true });
    expect(read('Resume')).toEqual(['Sam_Example.pdf']);
    expect(await fill('Photo', { kind: 'resume' })).toEqual({ ok: false, why: 'refused' });
  });

  it('does not take the address guessed by the site for an answer', async () => {
    show('editor-open');
    runTheSite();
    expect(await workable.ready(AbortSignal.timeout(100))).toBe('form');
    expect(read('Address')).toEqual([]);
    await fill('Address', text('Leeds, United Kingdom'));
    expect(read('Address')).toEqual(['Leeds, United Kingdom']);
  });

  it('takes an address kept from an earlier visit for an answer', async () => {
    show('editor-open');
    localStorage.setItem(
      'evergreen-persistence-3A88CA9155',
      '{"address":"London, United Kingdom"}',
    );
    await workable.ready(AbortSignal.timeout(100));
    expect(read('Address')).toEqual(['London, United Kingdom']);
  });
});

describe('the list of jobs', () => {
  const jobs: Record<string, Answer>[] = [
    {
      job_title: text('Senior Engineer'),
      job_company: text('Example Labs'),
      start_date: { kind: 'date', date: '2022-03-01' },
      is_current: { kind: 'checked', checked: true },
    },
    {
      job_title: text('Engineer'),
      job_company: text('Example Works'),
      start_date: { kind: 'date', date: '2020-07-01' },
      end_date: { kind: 'date', date: '2022-02-01' },
    },
  ];
  const ofJobs = () => workable.fields().filter((f) => f.row?.list === 'work');
  const answerTo = (f: Field) => jobs[f.row!.index]?.[f.meaning ?? ''];
  const shown = () =>
    [...document.querySelectorAll('[data-ui="group"]')].map((entry) =>
      [...entry.querySelectorAll('dd')].map((dd) => $('span', dd)!.textContent),
    );
  const ENTRIES = [
    ['Senior Engineer', 'Example Labs', 'March 2022 - Present'],
    ['Engineer', 'Example Works', 'July 2020 - February 2022'],
  ];

  beforeEach(async () => {
    show('editor-open');
    runTheSite();
    await workable.openRows({ work: 2, education: 0 });
  });

  it('asks for the parts of each job, without leaving an editor open', () => {
    expect($('[data-ui="editor"]')).toBeNull();
    const first = workable.fields().filter((f) => f.row?.index === 0);
    expect(first.map((f) => [f.meaning, f.question, f.kind, f.required])).toEqual([
      ['job_title', 'Title', 'text', true],
      ['job_company', 'Company', 'text', false],
      [null, 'Industry', 'text', false],
      ['job_description', 'Summary', 'long_text', false],
      ['start_date', 'Start date', 'date', false],
      ['end_date', 'End date', 'date', false],
      ['is_current', 'I currently work here', 'yes_no', false],
    ]);
    expect(first[0]!.section).toBe('Experience');
  });

  it('a list that holds an entry this fill did not add is the user’s: nothing is asked or changed', async () => {
    const entry = `<li><div data-ui="group"><dl><dd data-ui="title"><span>Staff Engineer</span></dd>
      <dd data-ui="period"><span>March 2024 - Present</span></dd></dl>
      <a data-ui="edit-section"></a></div></li>`;
    $('div[data-ui="experience"]')!.insertAdjacentHTML('beforeend', `<ul>${entry}</ul>`);
    pressed = [];
    await workable.openRows({ work: 2, education: 0 });
    expect(ofJobs()).toEqual([]);
    expect(pressed).toEqual([]);
  });

  it('goes on with the entries it added itself', async () => {
    for (const f of ofJobs())
      if (answerTo(f) && f.row!.index === 1) void workable.fill(f, answerTo(f)!, null);
    await vi.waitFor(() => expect(shown()).toEqual([ENTRIES[1]]));
    await workable.openRows({ work: 2, education: 0 });
    const title = ofJobs().filter((f) => f.meaning === 'job_title');
    expect(title.map((f) => workable.read(f))).toEqual([[], ['Engineer']]);
  });

  it('enters all answers of a job together, the newest job on top', async () => {
    pressed = [];
    const results = await Promise.all(
      ofJobs().flatMap((f) => {
        const answer = answerTo(f);
        return answer ? [workable.fill(f, answer, null)] : [];
      }),
    );
    expect(results.every((r) => r.ok)).toBe(true);
    expect(shown()).toEqual(ENTRIES);
    expect(pressed).toEqual(['add-section', 'save-section', 'add-section', 'save-section']);
    const held = Object.fromEntries(
      ofJobs().map((f) => [`${f.row!.index} ${f.meaning}`, workable.read(f)]),
    );
    expect(held).toMatchObject({
      '0 job_title': ['Senior Engineer'],
      '0 start_date': ['March 2022'],
      '0 is_current': ['Yes'],
      '1 end_date': ['February 2022'],
      '1 is_current': ['No'],
    });
    expect(held).not.toHaveProperty('0 end_date');
  });

  it('is filled while the CV is sent, and the phone number, checked late by the page, goes last', () => {
    const order = new Map(workable.fields().map((f) => [f.meaning, workable.order(f)]));
    const rest = workable.fields().filter((f) => f.meaning !== 'phone');
    expect(new Set(rest.map((f) => workable.order(f)))).toEqual(new Set([order.get('resume')]));
    expect(order.get('phone')).toBeGreaterThan(order.get('resume')!);
  });

  it('keeps an answer typed right after the editor closed', async () => {
    const title = ofJobs().find((f) => f.meaning === 'job_title')!;
    const results = await Promise.all([
      workable.fill(title, text('Engineer'), null),
      fill('First name', text('Sam')),
    ]);
    expect(results).toEqual([{ ok: true }, { ok: true }]);
    expect(read('First name')).toEqual(['Sam']);
  });

  it('can be given the answers one at a time, the oldest job first', async () => {
    for (const f of ofJobs().sort((a, b) => b.row!.index - a.row!.index)) {
      const answer = answerTo(f);
      if (answer && f.meaning !== 'is_current' && f.meaning !== 'end_date')
        expect(await workable.fill(f, answer, null)).toEqual({ ok: true });
    }
    expect(shown()).toEqual([
      ['Senior Engineer', 'Example Labs', 'March 2022'],
      ['Engineer', 'Example Works', 'July 2020'],
    ]);
  });

  it('leaves nothing behind when the site does not take an entry', async () => {
    const company = ofJobs().find((f) => f.meaning === 'job_company')!;
    expect(await workable.fill(company, text('Example Labs'), null)).toEqual({
      ok: false,
      why: 'refused',
    });
    expect($('[data-ui="editor"]')).toBeNull();
    expect(shown()).toEqual([]);
  });

  it('does not touch an editor the user has open', async () => {
    $('div[data-ui="experience"] [data-ui="add-section"]')!.click();
    $<HTMLInputElement>('[data-ui="editor"] [name="title"]')!.value = 'Mine';
    const title = ofJobs()[0]!;
    expect(await workable.fill(title, text('Engineer'), null)).toMatchObject({ ok: false });
    expect($<HTMLInputElement>('[data-ui="editor"] [name="title"]')!.value).toBe('Mine');
  });
});

describe('a date as its box wants it', () => {
  it.each([
    ['MM/DD/YYYY', '06/15/2020'],
    ['DD/MM/YYYY', '15/06/2020'],
    ['MM/YYYY', '06/2020'],
    ['JJ/MM/AAAA', '15/06/2020'],
    ['TT.MM.JJJJ', '15.06.2020'],
    ['ΜΜ/ΕΕΕΕ', '06/2020'],
  ])('%s', async (placeholder, written) => {
    const { dateText } = await import('./workable-page');
    expect(dateText(placeholder, '2020-06-15')).toBe(written);
  });
});

describe('the page', () => {
  const kind = () => workable.ready(AbortSignal.timeout(50));

  it('tells a form, a closed job, an error and a sent application apart', async () => {
    show('choices');
    expect(await kind()).toBe('form');
    document.body.innerHTML = '<h1>Job Openings</h1>';
    expect(await kind()).toBe('no_form');
    history.replaceState(null, '', '/example/?not_found=true');
    expect(await kind()).toBe('job_closed');
    history.replaceState(null, '', '/oops');
    expect(await kind()).toBe('job_closed');
    history.replaceState(null, '', '/example/j/3A88CA9155/apply/?success');
    document.body.innerHTML = '<div data-ui="successful-submit">Thank you!</div>';
    expect(await kind()).toBe('submitted');
    expect(workable.submitted()).toBe(true);
  });

  it('has one page, and a submit button it only points at', () => {
    show('choices');
    expect(workable.next()).toBeNull();
    expect(workable.submit()?.textContent?.trim()).toBe('Submit application');
    expect(workable.submitted()).toBe(false);
  });

  it('has an address made of the board and the posting', async () => {
    const { workableAddress } = await import('./workable');
    const job = { boardSlug: 'example', externalId: '3A88CA9155' };
    expect(workableAddress(job as Parameters<typeof workableAddress>[0])).toBe(
      'https://apply.workable.com/example/j/3A88CA9155/apply/',
    );
  });
});
