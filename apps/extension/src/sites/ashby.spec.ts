// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Field, Site } from '../form/types';

/**
 * The adapter against real forms (__fixtures__/ashby), with a stand-in for the site's script: it
 * reacts to the same events, and reports each save the way the browser does.
 */

const C = 'ashby-application-form';
let ashby: Site;
let seen: (entries: object[]) => void;
/** What the page sent to Ashby, in order: the question's path. */
let sent: string[];
/** The status of the next saves; 200 when empty. */
let statuses: number[];
/** How long a file takes to get to Ashby. */
let uploadMs: number;
/** How long a save takes. */
let saveMs: number;
/** Whether replies overtake each other, so that the page finds a text it sent missing in the last one. */
/** When each save of an answer began. */
let savedAt: number[];
let overtaken: boolean;

class FakeObserver {
  constructor(callback: (list: { getEntries: () => object[] }) => void) {
    seen = (entries) => callback({ getEntries: () => entries });
  }
  observe() {}
  disconnect() {}
}

class FakeFiles {
  files: File[] = [];
  items = { add: (file: File) => this.files.push(file) };
}

function call(op: string, status = 200) {
  const entry = {
    name: `https://jobs.ashbyhq.com/api/non-user-graphql?op=${op}`,
    startTime: performance.now(),
    responseStatus: status,
  };
  setTimeout(() => seen([entry]), saveMs);
}
function saved(from: Element) {
  sent.push(from.closest<HTMLElement>('[data-field-path]')!.dataset.fieldPath!);
  savedAt.push(performance.now());
  call('ApiSetFormValue', statuses.shift() ?? 200);
}

/** A list the page opens over the form, as kept in the fixture's <template>. */
function openPopup(input: HTMLInputElement, holding: string) {
  const kept = [...document.querySelectorAll('template')].find((t) =>
    t.content.textContent?.includes(holding),
  )!;
  const popup = document.createElement('div');
  popup.id = 'popup';
  popup.append(kept.content.cloneNode(true));
  for (const option of popup.querySelectorAll('[role=option]'))
    option.addEventListener('click', () => {
      input.value = (option.querySelector('span') ?? option).textContent!;
      popup.remove();
      saved(input);
    });
  document.body.append(popup);
}

function runTheSite() {
  const before = new Map<Element, string>();
  // Half a second after typing the page looks whether the text is saved, and sends it again if not.
  // Leaving the box ends that only once the page was drawn anew: with the reply to the save.
  const looks = new Map<Element, { timer: ReturnType<typeof setTimeout>; from: number }>();
  document.addEventListener('input', (event) => {
    const box = event.target as HTMLInputElement;
    if (!overtaken || !box.matches(`[type=text], [type=email]`) || box.matches('[role=combobox]'))
      return;
    const timer = setTimeout(() => saved(box), 500);
    looks.set(box, { timer, from: performance.now() });
  });
  document.addEventListener('focusout', (event) => {
    const box = event.target as HTMLInputElement;
    const look = looks.get(box);
    if (look && performance.now() - look.from >= saveMs) clearTimeout(look.timer);
    if (box.matches('[role=combobox]') || (before.get(box) ?? '') === box.value) return;
    if (statuses[0] === undefined || statuses[0] === 200) before.set(box, box.value);
    saved(box);
  });
  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    const yesNo = target.closest<HTMLElement>('button[data-option]');
    if (yesNo) {
      const was = yesNo.getAttribute('aria-pressed') === 'true';
      for (const b of yesNo.parentElement!.querySelectorAll('button'))
        b.setAttribute('aria-pressed', 'false');
      yesNo.setAttribute('aria-pressed', String(!was)); // a second click clears it
      if (!was) saved(yesNo);
    } else if (target.matches('input[type=radio], input[type=checkbox]')) {
      saved(target);
    } else if (target.closest(`fieldset button`)) {
      openPopup(target.closest('button')!.previousElementSibling as HTMLInputElement, 'Agency');
    }
  });
  document.addEventListener('input', (event) => {
    const input = event.target as HTMLInputElement;
    if (input.matches(`.${C}-input-date`)) saved(input);
    if (!input.matches('[role=combobox]') || input.closest('fieldset')) return;
    openPopup(input, input.placeholder.includes('school') ? 'University of Leeds' : 'London');
  });
  document.addEventListener('pointerdown', () => document.querySelector('#popup')?.remove());
  document.addEventListener('change', (event) => {
    const input = event.target as HTMLInputElement;
    if (input.type !== 'file') return;
    const name = (input.files as unknown as File[])[0]!.name;
    input.insertAdjacentHTML(
      'afterend',
      `<p class="${C}-input-file-item-name">${name}</p><button class="${C}-input-file-item-delete"></button>`,
    );
    call('ApiCreateFileUploadHandle');
    const status = statuses.shift() ?? 200;
    sent.push(input.id);
    if (status !== 200) return;
    setTimeout(() => {
      sent.push('the file is in');
      call('ApiSetFormValueToFile');
    }, uploadMs);
  });
}

function show(fixture: string) {
  const html = readFileSync(
    join(import.meta.dirname, `__fixtures__/ashby/${fixture}.html`),
    'utf8',
  );
  document.open();
  document.write(html);
  document.close();
}

beforeEach(async () => {
  sent = [];
  statuses = [];
  uploadMs = 5;
  saveMs = 2;
  savedAt = [];
  overtaken = false;
  vi.resetModules();
  vi.stubGlobal('PerformanceObserver', FakeObserver);
  vi.stubGlobal('DataTransfer', FakeFiles);
  Object.defineProperty(HTMLInputElement.prototype, 'files', { writable: true, value: null });
  ({ ashby } = await import('./ashby'));
});

const about = (question: string | RegExp): Field => {
  const found = ashby
    .fields()
    .find((f) =>
      typeof question === 'string' ? f.question === question : question.test(f.question),
    );
  if (!found) throw new Error(`no such question: ${question}`);
  return found;
};

describe('the questions of a form', () => {
  it('lists every question in page order, with its kind and whether it is required', () => {
    show('openai');
    expect(ashby.fields().map((f) => [f.question.slice(0, 40), f.kind, f.required])).toEqual(
      [
        ['Legal Name', 'text', true],
        ['Preferred Name (if applicable)', 'text', false],
        ['Email', 'text', true],
        ['Resume', 'file', true],
        ['Phone Number', 'text', true],
        ['Where are you currently located?', 'text', true],
        ['When can you start a new role?', 'date', true],
        ['Are you authorized to work in the country', 'yes_no', true],
        ['Will you now or in the future require spo', 'yes_no', true],
        ['Are you able to work from our US office t', 'yes_no', true],
        ['Additional Information', 'long_text', false],
        ['Applicant Arbitration Agreement Acknowle', 'multi_choice', true],
        ['I hereby certify that I have not knowing', 'multi_choice', true],
        ['Veteran Status', 'choice', false],
      ].map(([q, ...rest]) => [(q as string).slice(0, 40), ...rest]),
    );
  });

  it('knows what the site itself says a field is', () => {
    show('1password');
    const meanings = Object.fromEntries(
      ashby.fields().flatMap((f) => (f.meaning ? [[f.meaning, f.question]] : [])),
    );
    expect(meanings).toEqual({
      resume: 'Resume',
      full_name: 'Full Name',
      email: 'Email',
      phone: 'Phone Number',
      location: 'Current Location',
    });
  });

  it('gives the options and the section, and leaves a long list to options()', () => {
    show('1password');
    expect(about(/^Size of company/).options).toEqual([
      '>100',
      '101-999',
      '1000-2499',
      '2500-4999',
      '5000+',
    ]);
    expect(about('LinkedIn URL').section).toBe('Links');
    expect(about('Do you identify as transgender?').section).toBe(
      'Candidate Demographic Survey for 1Password',
    );
    expect(about('What brought you to this job posting')).toMatchObject({
      kind: 'choice',
      options: [],
    });
  });

  it('leaves agreeing, vouching and permissions to the user', () => {
    show('1password');
    const left = () => ashby.fields().flatMap((f) => (f.userOnly ? [f.question.slice(0, 50)] : []));
    expect(left()).toEqual([
      'I understand that 1Password offers of employment a',
      'Interested in learning more about exciting careers',
      'Do you agree to allow 1Password to contact you abo',
    ]);
    show('openai');
    expect(left()).toEqual([
      'Applicant Arbitration Agreement Acknowledgement',
      'I hereby certify that I have not knowingly withhel',
    ]);
    show('ramp');
    expect(left().map((q) => q.split(':')[0])).toEqual(['SMS', 'WhatsApp']);
  });

  it('splits the schools list into one question per part', () => {
    show('ramp');
    const school = ashby.fields().filter((f) => f.row);
    expect(school.map((f) => [f.meaning, f.question, f.kind, f.required])).toEqual([
      ['school', 'School', 'text', true],
      ['degree', 'Degree', 'text', false],
      ['field_of_study', 'Field of Study', 'text', false],
      ['start_date', 'Start Date', 'date', false],
      ['end_date', 'End Date', 'date', false],
      ['is_current', 'Still Student?', 'yes_no', false],
    ]);
    expect(school.every((f) => f.row!.list === 'education' && f.row!.index === 0)).toBe(true);
  });

  it.each(['1password', 'ramp', 'openai'])('%s: every id is there once, and stays', (fixture) => {
    show(fixture);
    const ids = ashby.fields().map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ashby.fields().map((f) => f.id)).toEqual(ids);
  });
});

describe('filling', () => {
  const text = (value: string) => ({ kind: 'text' as const, text: value });
  const options = (...names: string[]) => ({ kind: 'options' as const, options: names });

  beforeEach(() => {
    show('1password');
    runTheSite();
  });

  it('types a text, and is done when Ashby has it', async () => {
    const name = about('Full Name');
    expect(await ashby.fill(name, text('Sam Example'), null)).toEqual({ ok: true });
    expect(ashby.read(name)).toEqual(['Sam Example']);
    expect(sent).toEqual(['_systemfield_name']);
  });

  it('takes several answers at once and saves each', async () => {
    const answers = { 'Full Name': 'Sam Example', Email: 'sam@example.com', Pronouns: 'they' };
    const results = await Promise.all(
      Object.entries(answers).map(([question, value]) =>
        ashby.fill(about(question), text(value), null),
      ),
    );
    expect(ashby.overlaps).toBe(true);
    expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(sent).toHaveLength(3);
  });

  it('sends an answer again when Ashby turned it away', async () => {
    statuses = [429];
    const name = about('Full Name');
    expect(await ashby.fill(name, text('Sam Example'), null)).toEqual({ ok: true });
    expect(sent).toEqual(['_systemfield_name', '_systemfield_name']);
    // A choice is cleared first: a click on the chosen one takes it back.
    statuses = [429];
    const saas = about(/cybersecurity SaaS/);
    expect(await ashby.fill(saas, options('Yes'), null)).toEqual({ ok: true });
    expect(ashby.read(saas)).toEqual(['Yes']);
  }, 15_000);

  it('is refused when Ashby never takes it', async () => {
    statuses = [429, 429, 429, 429];
    expect(await ashby.fill(about('Full Name'), text('Sam Example'), null)).toEqual({
      ok: false,
      why: 'refused',
    });
  }, 15_000);

  it('does not click a choice that is chosen already', async () => {
    const saas = about(/cybersecurity SaaS/);
    const size = about(/^Size of company/);
    for (let i = 0; i < 2; i++) {
      expect(await ashby.fill(saas, options('No'), null)).toEqual({ ok: true });
      expect(await ashby.fill(size, options('101-999'), null)).toEqual({ ok: true });
    }
    expect(ashby.read(saas)).toEqual(['No']);
    expect(ashby.read(size)).toEqual(['101-999']);
    expect(sent).toHaveLength(2);
  });

  it('chooses several boxes, one save after the other', async () => {
    const background = about(/racial or ethnic background/);
    await ashby.fill(background, options('East Asian', 'White'), null);
    expect(ashby.read(background)).toEqual(['East Asian', 'White']);
    await ashby.fill(background, options('Prefer not to say'), null);
    expect(ashby.read(background)).toEqual(['Prefer not to say']);
  });

  it('opens a long list for its options, closes it, and picks from it', async () => {
    const heard = about('What brought you to this job posting');
    const names = await ashby.options(heard);
    expect(names).toContain('Blog / news article');
    expect(document.querySelector('#popup')).toBeNull();
    expect(await ashby.fill(heard, options('blog / news article'), null)).toEqual({ ok: true });
    expect(ashby.read(heard)).toEqual(['Blog / news article']);
    expect(await ashby.fill(heard, options('A bird told me'), null)).toEqual({
      ok: false,
      why: 'no_option',
    });
    expect(document.querySelector('#popup')).toBeNull();
  });

  it('picks the right London, and no other town when the place is not listed', async () => {
    const home = about('Current Location');
    const place = { city: 'London', region: null, country: 'CA' };
    const answer = { kind: 'text' as const, text: 'London, Canada', place };
    expect(await ashby.fill(home, answer, null)).toEqual({ ok: true });
    expect(ashby.read(home)).toEqual(['London, Ontario, Canada']);
    const nowhere = { city: 'London', region: null, country: 'FR' };
    expect(
      await ashby.fill(home, { kind: 'text', text: 'London, France', place: nowhere }, null),
    ).toEqual({ ok: false, why: 'no_option' });
  });

  it('gives the CV to the question that asks for it, never to "Autofill from resume"', async () => {
    const resume = { fileName: 'Sam_Example.pdf', bytes: new Uint8Array([37, 80, 68, 70]) };
    const changed: EventTarget[] = [];
    document.addEventListener('change', (event) => changed.push(event.target!));
    expect(await ashby.fill(about('Resume'), { kind: 'resume' }, resume)).toEqual({ ok: true });
    expect(changed.map((input) => (input as HTMLInputElement).id)).toEqual(['_systemfield_resume']);
    expect(ashby.read(about('Resume'))).toEqual(['Sam_Example.pdf']);
  });

  it('fills the rest while the CV is sent, and the last answer goes after it', async () => {
    uploadMs = 600; // Long enough for the rest on a busy computer.
    const resume = { fileName: 'Sam_Example.pdf', bytes: new Uint8Array([37, 80, 68, 70]) };
    const cv = about('Resume');
    const rest = ['Full Name', 'Email', 'Pronouns'].map(about);
    expect(rest.map((field) => ashby.order(field))).toEqual(rest.map(() => ashby.order(cv)));
    const results = await Promise.all([
      ashby.fill(cv, { kind: 'resume' }, resume),
      ...rest.map((field) => ashby.fill(field, text('sam@example.com'), null)),
    ]);
    expect(results.every((result) => result.ok)).toBe(true);
    // Every reply holds the whole form, and the page draws itself from it: the last one knows all.
    expect(sent.slice(-2)).toEqual(['the file is in', expect.any(String)]);
    expect(sent).toHaveLength(5);
  });

  it('does not wait with an answer when another one comes after it', async () => {
    uploadMs = 600; // Long enough for the rest on a busy computer.
    const resume = { fileName: 'Sam_Example.pdf', bytes: new Uint8Array([37, 80, 68, 70]) };
    const later = new Promise((resolve) => setTimeout(resolve, 40));
    await Promise.all([
      ashby.fill(about('Resume'), { kind: 'resume' }, resume),
      ashby.fill(about('Full Name'), text('Sam Example'), null),
      ashby.fill(about('Email'), text('sam@example.com'), null),
      later.then(() => ashby.fill(about('Pronouns'), text('they/them'), null)),
    ]);
    const inFile = sent.indexOf('the file is in');
    expect(sent.slice(0, inFile)).toContain('_systemfield_email');
    expect(sent.slice(inFile + 1)).toHaveLength(1);
  });

  it('keeps the page from sending a text a second time', async () => {
    overtaken = true;
    saveMs = 60;
    await ashby.fill(about('Full Name'), text('Sam Example'), null);
    await new Promise((resolve) => setTimeout(resolve, 520));
    expect(sent).toEqual(['_systemfield_name']);
  });

  it('sends the last answer after a text the page did send a second time', async () => {
    overtaken = true;
    saveMs = 540;
    await ashby.fill(about('Full Name'), text('Sam Example'), null);
    overtaken = false;
    await ashby.fill(about('Pronouns'), text('they/them'), null);
    expect(sent).toEqual(['_systemfield_name', '_systemfield_name', expect.any(String)]);
    // The second save is over 540 ms after it began, and only then comes the last answer.
    expect(savedAt[2]! - savedAt[1]!).toBeGreaterThan(530);
  });

  it('never fills what only the user may answer', async () => {
    const agree = about(/^I understand that 1Password/);
    expect(await ashby.fill(agree, options('I understand'), null)).toEqual({
      ok: false,
      why: 'refused',
    });
    expect(sent).toEqual([]);
  });

  it('writes a date the way the site reads it in every time zone', async () => {
    show('openai');
    runTheSite();
    const start = about('When can you start a new role?');
    await ashby.fill(start, { kind: 'date', date: '2027-02-01' }, null);
    expect(ashby.read(start)).toEqual(['02/01/2027']);
  });

  it('enters the parts of a school together, and saves them once', async () => {
    show('ramp');
    runTheSite();
    const part = (meaning: string) => ashby.fields().find((f) => f.meaning === meaning)!;
    const results = await Promise.all([
      ashby.fill(part('degree'), text('Bachelor of Science'), null),
      ashby.fill(part('field_of_study'), text('Computer Science'), null),
      ashby.fill(part('start_date'), { kind: 'date', date: '2017-09-01' }, null),
    ]);
    expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(ashby.read(part('degree'))).toEqual(['Bachelor of Science']);
    expect(ashby.read(part('field_of_study'))).toEqual(['Computer Science']);
    expect(ashby.read(part('start_date'))).toEqual(['September 2017']);
    expect(sent).toHaveLength(1);
  });

  it('fills a school: name from the list, then its parts', async () => {
    show('ramp');
    runTheSite();
    const part = (meaning: string) => ashby.fields().find((f) => f.meaning === meaning)!;
    expect(await ashby.fill(part('school'), text('University of Leeds'), null)).toEqual({
      ok: true,
    });
    expect(ashby.read(part('school'))).toEqual(['University of Leeds']);
    expect(await ashby.fill(part('school'), text('Example Academy'), null)).toEqual({
      ok: false,
      why: 'no_option',
    });
  });
});

describe('the page', () => {
  const soon = () => AbortSignal.timeout(200);

  it('tells a form, a closed job and a sent application apart', async () => {
    show('1password');
    expect(await ashby.ready(soon())).toBe('form');
    expect(ashby.submitted()).toBe(false);
    show('job_closed');
    expect(await ashby.ready(soon())).toBe('job_closed');
    document.body.innerHTML = `<div class="${C}-success-container">Success</div>`;
    expect(await ashby.ready(soon())).toBe('submitted');
    expect(ashby.submitted()).toBe(true);
    document.body.innerHTML = '<h1>Something else</h1>';
    expect(await ashby.ready(soon())).toBe('no_form');
  });

  it('waits for a form that is drawn later', async () => {
    show('openai');
    const form = document.body.innerHTML;
    document.body.innerHTML = '<div id="root"></div>';
    const ready = ashby.ready(AbortSignal.timeout(2000));
    setTimeout(() => (document.body.innerHTML = form), 20);
    expect(await ready).toBe('form');
  });

  it('does not wait for a form the site was too busy to give', async () => {
    document.body.innerHTML = '<h1>Software Engineer</h1>';
    const ready = ashby.ready(AbortSignal.timeout(3000));
    call('ApiJobPosting', 429);
    const before = performance.now();
    expect(await ready).toBe('no_form');
    expect(performance.now() - before).toBeLessThan(1000);
  });

  it('has one page, and a submit button it only points at', () => {
    show('1password');
    expect(ashby.next()).toBeNull();
    expect(ashby.submit()?.textContent).toBe('Submit Application');
  });
});

describe('the address of the form', () => {
  it('is the posting with /application', async () => {
    const { ashbyAddress } = await import('./ashby');
    const job = { boardSlug: 'example.labs', externalId: 'fe895753-ca89-4266-ab5c-85cb39950cee' };
    expect(ashbyAddress(job as Parameters<typeof ashbyAddress>[0])).toBe(
      'https://jobs.ashbyhq.com/example.labs/fe895753-ca89-4266-ab5c-85cb39950cee/application',
    );
  });
});
