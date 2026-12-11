// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { greenhouse, greenhouseAddress } from './greenhouse';
import { ask, openPage } from './open-page';

const job = {
  id: '1',
  title: 'Software Engineer',
  company: 'Example',
  countries: ['GB'],
  status: 'open' as const,
  ats: 'greenhouse' as const,
  boardSlug: 'example',
  externalId: '7172701',
  url: 'https://jobs.example.com/listing/7172701?gh_jid=7172701',
};
const open = (name: string) => openPage('greenhouse', name);
const soon = () => AbortSignal.timeout(50);

const focus = vi.spyOn(HTMLElement.prototype, 'focus');
const keys: string[] = [];
const noteKey = (event: Event) => keys.push((event as KeyboardEvent).key);
beforeEach(() => document.addEventListener('keydown', noteKey));
afterEach(() => {
  vi.restoreAllMocks();
  document.removeEventListener('keydown', noteKey);
  expect(focus).not.toHaveBeenCalled();
  expect(keys).toEqual([]);
});

describe('greenhouseAddress', () => {
  // Real postings: dropbox, navvis and govtech (its own region).
  it.each([
    [
      'dropbox',
      '7172701',
      'https://job-boards.greenhouse.io/embed/job_app?for=dropbox&token=7172701',
    ],
    [
      'navvis',
      '4940422101',
      'https://job-boards.eu.greenhouse.io/embed/job_app?for=navvis&token=4940422101',
    ],
    [
      'govtech',
      '4004429201',
      'https://job-boards.anz.greenhouse.io/embed/job_app?for=govtech&token=4004429201',
    ],
    [
      'gitlab',
      '8962191002',
      'https://job-boards.greenhouse.io/embed/job_app?for=gitlab&token=8962191002',
    ],
  ])('%s %s: the region is in the number', (boardSlug, externalId, address) => {
    expect(greenhouseAddress({ ...job, boardSlug, externalId })).toBe(address);
  });

  it('reads a short number that ends in 101 as an ordinary one', () => {
    expect(greenhouseAddress({ ...job, externalId: '6127101' })).toContain(
      '//job-boards.greenhouse',
    );
  });
});

describe('what the page is', () => {
  it.each([
    ['closed-caylent-6127590004', 'job_closed'],
    ['gone-board-xai', 'job_closed'],
    ['confirmation-gitlab', 'submitted'],
  ])('%s is %s', async (page, kind) => {
    open(page);
    expect(await greenhouse.ready(soon())).toBe(kind);
    expect(greenhouse.submitted()).toBe(kind === 'submitted');
  });

  it('takes no values until the form has asked for its upload addresses', async () => {
    open('gitlab-8962191002');
    expect(await greenhouse.ready(soon())).toBe('no_form');
    const asked = {
      name: 'https://job-boards.greenhouse.io/uncacheable_attributes/presigned_fields?x=1',
      responseEnd: 900,
    };
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([asked] as never);
    expect(await greenhouse.ready(soon())).toBe('form');
  });
});

describe('fields', () => {
  it('finds the fixed fields by id, with what they mean', () => {
    open('gitlab-8962191002');
    const fields = greenhouse.fields();
    expect(fields.slice(0, 7).map((f) => [f.id, f.kind, f.required, f.meaning])).toEqual([
      ['first_name', 'text', true, 'first_name'],
      ['last_name', 'text', true, 'last_name'],
      ['email', 'text', true, 'email'],
      ['country', 'choice', false, 'phone_country'],
      ['phone', 'text', false, 'phone'],
      ['resume', 'file', true, 'resume'],
      ['cover_letter', 'file', false, 'cover_letter'],
    ]);
    expect(fields.slice(-3).map((f) => [f.question, f.meaning, f.section])).toEqual([
      ['Gender', 'gender', 'Voluntary Self-Identification'],
      ['Are you Hispanic/Latino?', 'hispanic_or_latino', 'Voluntary Self-Identification'],
      ['Veteran Status', 'veteran', 'Voluntary Self-Identification'],
    ]);
    expect(new Set(fields.map((f) => f.id)).size).toBe(fields.length);
  });

  it('puts the rows of work and education in their lists', () => {
    open('dropbox-7172701');
    const rows = greenhouse.fields().filter((f) => f.row);
    expect(rows.map((f) => [f.row!.list, f.row!.index, f.meaning, f.kind])).toEqual([
      ['work', 0, 'job_company', 'text'],
      ['work', 0, 'job_title', 'text'],
      ['work', 0, 'start_month', 'choice'],
      ['work', 0, 'start_year', 'text'],
      ['work', 0, 'end_month', 'choice'],
      ['work', 0, 'end_year', 'text'],
      ['work', 0, 'is_current', 'yes_no'],
      ['education', 0, 'school', 'text'],
      ['education', 0, 'degree', 'choice'],
    ]);
    const current = rows.find((f) => f.meaning === 'is_current')!;
    expect(current.userOnly).toBe(false);
    const end = rows.find((f) => f.meaning === 'end_month')!;
    expect(greenhouse.order(current)).toBeLessThan(greenhouse.order(end));
  });

  it('leaves out an end date that "Current role" turned off', () => {
    open('dropbox-7172701');
    (document.getElementById('end-date-year-0') as HTMLInputElement).disabled = true;
    expect(greenhouse.fields().map((f) => f.id)).not.toContain('end-date-year-0');
  });

  it('gives the boxes of a group as options, without the required star', () => {
    open('dropbox-7172701');
    const heard = ask(greenhouse, 'How did you hear about this role?');
    expect(heard).toMatchObject({
      question: 'How did you hear about this role? (Please select all that apply)',
      kind: 'multi_choice',
      required: true,
      userOnly: false,
    });
    expect(heard.options.slice(0, 3)).toEqual([
      'BuiltIn',
      'Contacted by Recruiter',
      'Dropbox Career Site',
    ]);
  });

  it('tells a dropdown for several answers from one for one', () => {
    open('trivago-8878851002');
    expect(ask(greenhouse, 'Your Citizenship(s)').kind).toBe('multi_choice');
    expect(ask(greenhouse, 'In which Country do you currently live?').kind).toBe('choice');
    expect(ask(greenhouse, 'Copy of your Work Permit').meaning).toBeNull();
  });

  it('leaves consents to the user, a box or a dropdown', () => {
    open('navvis-4940422101');
    const own = greenhouse.fields().filter((f) => f.userOnly);
    expect(own.map((f) => f.id)).toEqual(['question_9405119101', 'gdpr_consent_given']);
  });
});

describe('read gives what a filled form shows', () => {
  it('monzo, filled', () => {
    open('monzo-6635595-filled');
    const held = Object.fromEntries(greenhouse.fields().map((f) => [f.id, greenhouse.read(f)]));
    expect(held).toMatchObject({
      phone: ['+44 7700 900123'],
      country: ['+44'],
      resume: ['Sam_Example.pdf'],
      question_54208644: ['London'],
      '627': ['Prefer not to say', 'Genderqueer / Genderfluid'],
      first_name: [],
      // Typed in the search, and not chosen.
      'candidate-location': [],
      '628': [],
    });
    expect(held.gdpr_demographic_data_consent_given).toHaveLength(1);
  });
});

describe('options', () => {
  it('reads an open list, in its order', async () => {
    open('dropbox-7172701');
    const degrees = await greenhouse.options(ask(greenhouse, 'Degree'));
    expect(degrees).toHaveLength(13);
    expect(degrees.slice(0, 2)).toEqual(['Associate', 'Bachelor']);
  });
});

describe('fill', () => {
  it('writes text with an input event the page hears', async () => {
    open('gitlab-8962191002');
    const heard = vi.fn();
    document.addEventListener('input', heard);
    const name = ask(greenhouse, 'First Name');
    expect(await greenhouse.fill(name, { kind: 'text', text: 'Sam' }, null)).toEqual({ ok: true });
    expect(greenhouse.read(name)).toEqual(['Sam']);
    expect(heard).toHaveBeenCalledOnce();
    expect(heard.mock.calls[0]![0].target.id).toBe('first_name');
    document.removeEventListener('input', heard);
  });

  it('refuses a text longer than the field takes, and writes none of it', async () => {
    open('gitlab-8962191002');
    const field = ask(greenhouse, 'LinkedIn Profile');
    const long = { kind: 'text' as const, text: 'x'.repeat(256) };
    expect(await greenhouse.fill(field, long, null)).toEqual({ ok: false, why: 'refused' });
    expect(greenhouse.read(field)).toEqual([]);
  });

  it('ticks exactly the boxes asked for', async () => {
    open('dropbox-7172701');
    const heard = ask(greenhouse, 'How did you hear about this role?');
    const tick = (options: string[]) => greenhouse.fill(heard, { kind: 'options', options }, null);
    expect(await tick(['BuiltIn', 'Facebook'])).toEqual({ ok: true });
    expect(greenhouse.read(heard)).toEqual(['BuiltIn', 'Facebook']);
    expect(await tick(['Facebook'])).toEqual({ ok: true });
    expect(greenhouse.read(heard)).toEqual(['Facebook']);
    expect(await tick(['A friend of mine'])).toEqual({ ok: false, why: 'no_option' });
    expect(greenhouse.read(heard)).toEqual(['Facebook']);
  });

  it('ticks "Current role"', async () => {
    open('dropbox-7172701');
    const current = ask(greenhouse, 'Current role');
    expect(await greenhouse.fill(current, { kind: 'checked', checked: true }, null)).toEqual({
      ok: true,
    });
    expect(greenhouse.read(current)).toEqual(['Current role']);
  });

  it('writes a year, and a date as the label asks', async () => {
    open('dropbox-7172701');
    const year = ask(greenhouse, 'Start date year');
    await greenhouse.fill(year, { kind: 'date', date: '2022-03-01' }, null);
    expect(greenhouse.read(year)).toEqual(['2022']);
  });

  it('chooses a month by its place, and refuses when the page does not show it', async () => {
    open('dropbox-7172701');
    const clicked: string[] = [];
    document.addEventListener('click', (event) =>
      clicked.push((event.target as Element).textContent ?? ''),
    );
    const month = ask(greenhouse, 'Start date month');
    const result = await greenhouse.fill(month, { kind: 'date', date: '2022-03-01' }, null);
    expect(clicked).toEqual(['March']);
    // No script runs on this saved page, so the choice is never taken.
    expect(result).toEqual({ ok: false, why: 'refused' });
  });

  it('counts a question that goes away once answered as answered', async () => {
    // Declining to give a race does this: the site then declines the question before it too.
    open('gitlab-8962191002');
    const gender = ask(greenhouse, 'Gender');
    const leave = () => gender.element.closest('.select')!.remove();
    document.addEventListener('click', leave, { once: true });
    const answer = { kind: 'options' as const, options: ['Decline To Self Identify'] };
    expect(await greenhouse.fill(gender, answer, null)).toEqual({ ok: true });
  });

  it('clicks nothing when the list has no such option', async () => {
    open('gitlab-8962191002');
    const clicked = vi.fn();
    document.addEventListener('click', clicked);
    const gender = ask(greenhouse, 'Gender');
    expect(await greenhouse.fill(gender, { kind: 'options', options: ['Other'] }, null)).toEqual({
      ok: false,
      why: 'no_option',
    });
    expect(clicked).not.toHaveBeenCalled();
    document.removeEventListener('click', clicked);
  });

  it('refuses an answer of the wrong kind', async () => {
    open('gitlab-8962191002');
    const refused = { ok: false, why: 'refused' };
    expect(await greenhouse.fill(ask(greenhouse, 'Resume/CV'), { kind: 'resume' }, null)).toEqual(
      refused,
    );
    expect(
      await greenhouse.fill(
        ask(greenhouse, 'First Name'),
        { kind: 'checked', checked: true },
        null,
      ),
    ).toEqual(refused);
  });
});

describe('adding rows', () => {
  it('the page never hears that its new row took the focus', async () => {
    open('dropbox-7172701');
    const rows = () => document.querySelectorAll('.employment-form');
    const add = document.querySelector('.employment--container button.add-another-button')!;
    // What the site does: the new row, and then the focus in its first field.
    add.addEventListener('click', () => {
      rows()[0]!.after(rows()[0]!.cloneNode(true));
      const first = rows()[1]!.querySelector('input')!;
      first.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    });
    const heard = vi.fn();
    document.addEventListener('focusin', heard);
    await greenhouse.openRows({ work: 2, education: 1 });
    expect(rows()).toHaveLength(2);
    expect(heard).not.toHaveBeenCalled();
    rows()[1]!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(heard).toHaveBeenCalledOnce();
    document.removeEventListener('focusin', heard);
  });
});

describe('order', () => {
  it('gives the phone’s number before its country, which the number sets by itself', () => {
    open('gitlab-8962191002');
    const [country, phone] = ['phone_country', 'phone'].map((meaning) =>
      greenhouse.fields().find((f) => f.meaning === meaning)!,
    );
    expect(greenhouse.order(phone!)).toBeLessThan(greenhouse.order(country!));
  });

  it('gives the CV last: what is filled while it is sent can take it off the form', () => {
    open('gitlab-8962191002');
    const fields = greenhouse.fields();
    const cv = fields.find((f) => f.meaning === 'resume')!;
    for (const other of fields.filter((f) => f.kind !== 'file'))
      expect(greenhouse.order(other)).toBeLessThan(greenhouse.order(cv));
  });

  it('searches the city and the schools beside the other fields', () => {
    const beside = (page: string) => {
      open(page);
      const { overlaps } = greenhouse;
      return greenhouse
        .fields()
        .filter((f) => typeof overlaps === 'function' && overlaps(f))
        .map((f) => f.meaning);
    };
    expect(beside('monzo-6635595-filled')).toEqual(['location']);
    expect(beside('dropbox-7172701')).toEqual(['school']);
  });
});

describe('buttons', () => {
  it('has no next page, and knows the one button that submits', () => {
    open('gitlab-8962191002');
    expect(greenhouse.next()).toBeNull();
    expect(greenhouse.submit()?.textContent).toBe('Submit application');
  });
});
