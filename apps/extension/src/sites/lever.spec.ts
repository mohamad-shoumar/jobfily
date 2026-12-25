// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fillPage } from '../form/fill-page';
import { addBrowserParts } from './general/browser-parts';
import { lever, leverAddress } from './lever';
import { ask, openPage } from './open-page';

const job = {
  id: '1',
  title: 'Software Engineer',
  company: 'Example',
  countries: ['GB'],
  status: 'open' as const,
  ats: 'lever' as const,
  boardSlug: 'example',
  externalId: '00000000-0000-4000-8000-000000000000',
  url: '',
};
const open = (name: string) => openPage('lever', name);
const soon = () => AbortSignal.timeout(50);
const sent = (name: string) =>
  new FormData(document.querySelector<HTMLFormElement>('#application-form')!).getAll(name);

const focus = vi.spyOn(HTMLElement.prototype, 'focus');
const keys: string[] = [];
const noteKey = (event: Event) => keys.push((event as KeyboardEvent).key);
beforeAll(addBrowserParts);
beforeEach(() => document.addEventListener('keydown', noteKey));
afterEach(() => {
  document.removeEventListener('keydown', noteKey);
  expect(focus).not.toHaveBeenCalled();
  expect(keys).not.toContain('Enter');
});

describe('leverAddress', () => {
  const at = (url: string) => leverAddress({ ...job, url });
  it.each([
    ['https://jobs.lever.co/BlackCloak/1b2c', 'https://jobs.lever.co/BlackCloak/1b2c/apply'],
    [
      'https://jobs.eu.lever.co/skaylink/1b2c?lever-source=x#top',
      'https://jobs.eu.lever.co/skaylink/1b2c/apply',
    ],
    ['https://jobs.lever.co/example/1b2c/apply/', 'https://jobs.lever.co/example/1b2c/apply'],
  ])('%s', (url, address) => {
    expect(at(url)).toBe(address);
  });

  it('is made from the board and the id when the link is elsewhere', () => {
    expect(at('https://careers.example.com/jobs/1b2c')).toBe(
      'https://jobs.lever.co/example/00000000-0000-4000-8000-000000000000/apply',
    );
  });
});

describe('what the page is', () => {
  it.each([
    ['closed', 'job_closed'],
    ['thanks', 'submitted'],
  ])('%s is %s', async (page, kind) => {
    open(page);
    expect(await lever.ready(soon())).toBe(kind);
    expect(lever.submitted()).toBe(kind === 'submitted');
  });

  it('takes no values until the page listens to the CV field', async () => {
    open('skaylink');
    expect(await lever.ready(soon())).toBe('no_form');
    // What the page's script does once it listens: a change hides the upload's messages.
    document.querySelector('#resume-upload-input')!.addEventListener('change', () => {
      document.querySelector<HTMLElement>('.resume-upload-working')!.style.display = 'none';
    });
    expect(await lever.ready(soon())).toBe('form');
  });
});

describe('fields', () => {
  it('finds the fixed fields by name, with what they mean', () => {
    open('keyloop');
    expect(
      lever
        .fields()
        .map((f) => f.meaning)
        .filter(Boolean),
    ).toEqual([
      'resume',
      'full_name',
      'pronouns',
      'email',
      'phone',
      'location',
      'current_company',
      'linkedin',
      'github',
      'website',
      'country',
    ]);
  });

  it('finds every visible question of the forms, as the form itself lists them', () => {
    for (const page of [
      'arraylabs',
      'elty',
      'keyloop',
      'mulberry',
      'redwoodstrategygroup',
      'skaylink',
    ]) {
      open(page);
      const asked = new Map(lever.fields().map((f) => [f.id, [f.question, f.required]]));
      let compared = 0;
      // The hidden description each set of questions is made from.
      for (const input of document.querySelectorAll<HTMLInputElement>(
        'input[name$="[baseTemplate]"]',
      )) {
        if (input.closest('.hidden')) continue;
        const { fields } = JSON.parse(input.value) as {
          fields: { text: string; required: boolean }[];
        };
        const group = input.name.replace(
          '[baseTemplate]',
          input.name.startsWith('surveys') ? '[responses]' : '',
        );
        for (const [at, field] of fields.entries()) {
          expect(asked.get(`${group}[field${at}]`), `${page}: ${field.text}`).toEqual([
            field.text.replace(/\s+/g, ' ').trim(),
            field.required,
          ]);
          compared += 1;
        }
      }
      expect(compared).toBeGreaterThan(0);
    }
  });

  it('reads options, yes or no, and the section', () => {
    open('elty');
    expect(ask(lever, 'Conosci Typescript?')).toMatchObject({
      kind: 'yes_no',
      options: ['Si', 'No'],
      required: true,
      section: 'Dev',
    });
  });

  it('leaves consents and riddles for people to the user', () => {
    open('skaylink');
    expect(
      lever
        .fields()
        .filter((f) => f.userOnly)
        .map((f) => f.question.slice(0, 22)),
    ).toEqual(['Human > AI - welche Za', 'Yes, Skaylink can cont']);
    open('elty');
    expect(ask(lever, 'Elty has my consent to retain').required).toBe(true);
    expect(ask(lever, 'Elty has my consent to retain').userOnly).toBe(true);
  });

  it('shows a survey and a signature only once the page does', () => {
    open('keyloop');
    const before = lever.fields().length;
    document.querySelector('[id^="countrySurvey_"]')!.classList.remove('hidden');
    expect(lever.fields().length).toBeGreaterThan(before);

    open('redwoodstrategygroup');
    const signature = () =>
      lever.fields().filter((f) => f.id.startsWith('eeo[disabilitySignature'));
    expect(signature()).toEqual([]);
    document.querySelector<HTMLElement>('#disabilitySignatureSection')!.style.display = 'block';
    expect(signature().map((f) => f.userOnly)).toEqual([true, true]);
  });
});

describe('fill', () => {
  it('writes text and says it changed, so the CV reader leaves it alone', async () => {
    open('skaylink');
    const heard: string[] = [];
    const note = (event: Event) =>
      heard.push(`${event.type} ${(event.target as HTMLInputElement).name}`);
    document.addEventListener('input', note);
    document.addEventListener('change', note);
    const name = ask(lever, 'Full name');
    expect(await lever.fill(name, { kind: 'text', text: 'Sam Example' }, null)).toEqual({
      ok: true,
    });
    expect(lever.read(name)).toEqual(['Sam Example']);
    expect(sent('name')).toEqual(['Sam Example']);
    expect(heard).toEqual(['input name', 'change name']);
  });

  it("sends the option's own value, which may not be the words shown", async () => {
    open('redwoodstrategygroup');
    const veteran = ask(lever, 'Veteran status');
    const words = 'I am not a protected veteran';
    expect(await lever.fill(veteran, { kind: 'options', options: [words] }, null)).toEqual({
      ok: true,
    });
    expect(lever.read(veteran)).toEqual([words]);
    expect(sent('eeo[veteran]')).toEqual(['I am not a Protected Veteran']);
  });

  it('never offers an option that stands for no answer', () => {
    open('mulberry');
    const site = ask(lever, 'Please share the job site');
    const select = document.querySelector<HTMLSelectElement>(`select[name="${site.id}"]`)!;
    expect(select.options[0]!.value).toBe('');
    expect(site.options).not.toContain(select.options[0]!.text.trim());
    expect(site.options).toHaveLength(select.options.length - 1);
  });

  it('chooses one of a set, and several of another', async () => {
    open('mulberry');
    const gender = ask(lever, 'What gender do you identify as?');
    const last = gender.options.at(-1)!;
    for (const option of [gender.options[0]!, last])
      expect(await lever.fill(gender, { kind: 'options', options: [option] }, null)).toEqual({
        ok: true,
      });
    expect(lever.read(gender)).toEqual([last]);

    const pronouns = ask(lever, 'Pronouns');
    const choose = (options: string[]) => lever.fill(pronouns, { kind: 'options', options }, null);
    expect(await choose(['She/her', 'They/them'])).toEqual({ ok: true });
    expect(await choose(['They/them'])).toEqual({ ok: true });
    expect(sent('pronouns')).toEqual(['They/them', '']);
    expect(await choose(['They/he'])).toEqual({ ok: false, why: 'no_option' });
    expect(lever.read(pronouns)).toEqual(['They/them']);
  });

  it('picks the city of the right country from the open list', async () => {
    open('mulberry');
    const field = ask(lever, 'Current location');
    const list = document.querySelector('.dropdown-results')!;
    const found = [...list.children];
    const held = document.querySelector<HTMLInputElement>('#selected-location')!;
    // What the page does: a key starts the search, and the mouse going down takes a city.
    document
      .querySelector('#location-input')!
      .addEventListener('keydown', () => list.append(...found));
    list.addEventListener('mousedown', (event) => {
      const name = (event.target as Element).textContent!;
      document.querySelector<HTMLInputElement>('#location-input')!.value = name;
      held.value = JSON.stringify({ name });
    });
    const answer = {
      kind: 'text' as const,
      text: 'London, Canada',
      place: { city: 'London', region: 'Ontario', country: 'CA' },
    };
    document.querySelector<HTMLElement>('.resume-upload-working')!.style.display = 'none';
    expect(await lever.fill(field, answer, null)).toEqual({ ok: true });
    expect(lever.read(field)).toEqual(['London, ON, CAN']);

    // The CV reader put another city in the hidden half.
    held.value = JSON.stringify({ name: 'London, Greater London, England, GBR' });
    expect(lever.read(field)).toEqual([]);

    const elsewhere = { ...answer, place: { city: 'London', region: null, country: 'ZA' } };
    expect(await lever.fill(field, elsewhere, null)).toEqual({ ok: false, why: 'no_option' });
    expect(sent('location')).toEqual(['']);
    expect(sent('selectedLocation')).toEqual(['']);
  });
});

describe('the CV reader', () => {
  const input = () => document.querySelector<HTMLInputElement>('#location-input')!;
  const held = () => document.querySelector<HTMLInputElement>('#selected-location')!;

  /** A page whose CV reader takes a moment and then fills in its city: no event, both halves. */
  function openWithReader(city: object & { name: string }) {
    open('mulberry');
    const working = document.querySelector<HTMLElement>('.resume-upload-working')!;
    working.style.display = 'none';
    document.querySelector<HTMLElement>('.resume-upload-oversize')!.style.display = 'none';
    input().value = '';
    const events: string[] = [];
    document.querySelector('#resume-upload-input')!.addEventListener('change', () => {
      working.style.display = 'block';
      setTimeout(() => {
        input().value = city.name;
        held().value = JSON.stringify(city);
        working.style.display = 'none';
        events.push('read');
      }, 100);
    });
    return events;
  }

  type Place = { city: string; region: string | null; country: string };
  const fillWith = (text: string, place: Place) =>
    fillPage(
      lever,
      {} as Parameters<typeof fillPage>[1],
      { fileName: 'Sam_Example.pdf', bytes: new TextEncoder().encode('%PDF-1.4') },
      {
        signal: AbortSignal.timeout(4_000),
        now: Date.now,
        answers: {
          needsOptions: () => false,
          rowCounts: () => ({ work: 0, education: 0 }),
          answerFor: ({ meaning }) =>
            meaning === 'resume'
              ? { answer: { kind: 'resume' }, source: 'resume' }
              : meaning === 'location'
                ? { answer: { kind: 'text', text, place }, source: 'profile' }
                : null,
        },
      },
    );
  const left = (result: Awaited<ReturnType<typeof fillWith>>) =>
    result.needsYou.map((need) => need.question);

  it('its city does not stay: the user’s own is searched meanwhile and picked after it', async () => {
    const events = openWithReader({ name: 'Lisbon' });
    const list = document.querySelector('.dropdown-results')!;
    const found = [...list.children];
    input().addEventListener('keydown', () => {
      events.push('searched');
      list.append(...found);
    });
    list.addEventListener('mousedown', (event) => {
      input().value = (event.target as Element).textContent!;
      held().value = JSON.stringify({ name: input().value });
      events.push('picked');
    });
    const place = { city: 'London', region: 'Ontario', country: 'CA' };
    const result = await fillWith('London, Canada', place);
    expect(events).toEqual(['searched', 'read', 'picked']);
    expect(sent('location')).toEqual(['London, ON, CAN']);
    expect(left(result)).not.toContain('Current location');
  });

  it('while the city search does not answer, its city is kept when it is the user’s', async () => {
    const london = { name: 'London', address: { city: 'London', country: { code: 'UK' } } };
    openWithReader(london);
    const place = { city: 'London', region: 'England', country: 'GB' };
    const result = await fillWith('London, United Kingdom', place);
    expect(sent('location')).toEqual(['London']);
    expect(JSON.parse(held().value)).toEqual(london);
    expect(left(result)).not.toContain('Current location');
  });

  it('a city search that got no answer beside it is made once more after it', async () => {
    vi.useFakeTimers();
    open('mulberry');
    const working = document.querySelector<HTMLElement>('.resume-upload-working')!;
    working.style.display = 'block';
    input().value = '';
    const list = document.querySelector('.dropdown-results')!;
    const found = [...list.children];
    // A connection that hung answers nothing while the CV is read, and is slow right after it.
    input().addEventListener('keydown', () => {
      if (working.style.display === 'none') setTimeout(() => list.append(...found), 18_000);
    });
    list.addEventListener('mousedown', (event) => {
      input().value = (event.target as Element).textContent!;
      held().value = JSON.stringify({ name: input().value });
    });
    setTimeout(() => (working.style.display = 'none'), 20_000);
    const place = { city: 'London', region: 'Ontario', country: 'CA' };
    const filled = lever.fill(
      ask(lever, 'Current location'),
      { kind: 'text', text: 'London, Canada', place },
      null,
    );
    await vi.advanceTimersByTimeAsync(40_000);
    expect(await Promise.race([filled, 'still at it'])).toEqual({ ok: true });
    expect(sent('location')).toEqual(['London, ON, CAN']);
    vi.useRealTimers();
  });
});

describe('a city search that never answers', () => {
  it('is given up after the first try, and the city is left for the user', async () => {
    vi.useFakeTimers();
    open('mulberry');
    document.querySelector<HTMLElement>('.resume-upload-working')!.style.display = 'none';
    const searches = vi.fn();
    document.querySelector('#location-input')!.addEventListener('keydown', searches);
    const place = { city: 'London', region: 'England', country: 'GB' };
    const filled = lever.fill(
      ask(lever, 'Current location'),
      { kind: 'text', text: 'London, England', place },
      null,
    );
    await vi.advanceTimersByTimeAsync(11_000);
    expect(await Promise.race([filled, 'still at it'])).toEqual({ ok: false, why: 'no_option' });
    expect(searches).toHaveBeenCalledTimes(1);
    expect(sent('location')).toEqual(['']);
    vi.useRealTimers();
  });
});

describe('order', () => {
  it('has as long for the city as for the CV, which it waits for', () => {
    open('keyloop');
    const { overlaps } = lever;
    const longer = lever.fields().filter((f) => typeof overlaps === 'function' && overlaps(f));
    expect(longer.map((f) => f.meaning)).toEqual(['location']);
  });

  it('asks first what shows other questions, and last the CV, with the location beside it', () => {
    open('keyloop');
    const order = (words: string) => lever.order(ask(lever, words));
    expect(order('What is your location?')).toBeLessThan(order('Full name'));
    expect(order('Full name')).toBeLessThan(order('Resume/CV'));
    expect(order('Current location')).toBe(order('Resume/CV'));
    open('skaylink');
    expect(order('Which location are you applying for?')).toBeLessThan(order('Full name'));
  });
});

describe('buttons', () => {
  it('has no next page, and knows the button that submits', () => {
    open('skaylink');
    expect(lever.next()).toBeNull();
    expect(lever.submit()?.textContent).toBe('Submit application');
  });
});
