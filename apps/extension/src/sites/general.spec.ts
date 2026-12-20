// @vitest-environment jsdom
import { FormQuestion } from '@jobfily/shared';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Answer, Field, ResumeFile } from '../form/types';
import { general } from './general';
import { addBrowserParts } from './general/browser-parts';
import { kindWithoutForm } from './general/page-kind';
import { ask, openPage } from './open-page';

/** Real public application forms that are on none of the sites with an adapter of their own. */
const open = (name: string) => openPage('general', name);
const show = (html: string, title = '') => {
  document.title = title;
  document.body.innerHTML = html;
};
const resume: ResumeFile = {
  fileName: 'Sam_Example.pdf',
  bytes: new TextEncoder().encode('%PDF-1.4'),
};
const fill = (field: Field, answer: Answer) => general.fill(field, answer, resume);
const text = (value: string): Answer => ({ kind: 'text', text: value });
const pick = (...options: string[]): Answer => ({ kind: 'options', options });
/** "kind* question": a star for required, "(user)" for one that is never filled. */
const asked = () =>
  general
    .fields()
    .map(
      (f) =>
        `${f.kind}${f.required ? '*' : ''}${f.userOnly ? ' (user)' : ''} ${f.question.slice(0, 40)}`,
    );

beforeAll(addBrowserParts);

const FORMS = [
  'breezy',
  'jazzhr',
  'jobvite-page-1',
  'jobvite-page-2',
  'jobvite-page-3',
  'personio',
  'pinpoint',
  'recruitee',
  'rippling',
  'teamtailor',
];

describe('the questions of a form, in its own words and order', () => {
  it('Breezy: the box people cannot see is not a question', () => {
    open('breezy');
    expect(document.querySelector('[name^="hp_"]')).not.toBeNull();
    expect(asked()).toEqual([
      'file* Upload Resume',
      'text* Full Name',
      'text* Email Address',
      'long_text Cover Letter',
      'yes_no* Are you eligible to work in the United S',
      'text* What was your undergraduate GPA?',
      'yes_no* Are you currently a student?',
      'text What is your Beli username?',
    ]);
  });

  it('JazzHR: checkboxes under one question are one question, and the captcha is the user’s', () => {
    open('jazzhr');
    expect(ask(general, 'How many years of professional')).toMatchObject({
      kind: 'multi_choice',
      required: true,
      options: ['0-2 years', '2-5 years', '5+ years'],
    });
    expect(asked().at(-1)).toBe('text* (user) Human Check');
    expect(general.fields()).toHaveLength(24);
  });

  it('Teamtailor: a menu and the hidden radios behind it are one question', () => {
    open('teamtailor');
    expect(asked()).toEqual([
      'choice* How did you hear about Tibber?',
      'yes_no* Are you authorised to work in any of the',
      'choice* Which best describes your experience wit',
      'text* What is your current notice period and e',
      'text* First name',
      'text* Last name',
      'text* Email',
      'text* Phone',
      'file* Upload resume',
      'file Additional files',
      'long_text Cover letter',
      'yes_no (user) Yes, Tibber can contact me directly abou',
    ]);
  });

  it('Rippling: labels tied by aria only, and the dial code’s list is no question', () => {
    open('rippling');
    expect(asked()).toEqual([
      'file* CV',
      'text* First name',
      'text* Last name',
      'text* Email',
      'choice Pronouns',
      'text Current company',
      'text* Phone number',
      'text* Location',
      'text* LinkedIn Link',
      'file Cover letter',
      'choice Gender',
      'choice Please identify your race',
      'choice Are you Hispanic/Latino?',
      'choice Veteran Status',
      'choice (user) Tick Yes or No to indicate your agreemen',
    ]);
  });

  it('Pinpoint: a consent is the user’s, and a section’s title is not a question', () => {
    open('pinpoint');
    expect(general.fields()).toHaveLength(14);
    expect(ask(general, 'Allow us to process')).toMatchObject({ userOnly: true, required: true });
    expect(ask(general, 'First Name').section).toBe('Personal Details');
  });

  it('Rippling: the title of the page is not a section', () => {
    open('rippling');
    const title = document.querySelector('h1')!;
    expect(title.textContent).toMatch(/^Application: Staff Software Engineer/);
    expect(ask(general, 'First name').section).toBeNull();
    // Several of them do part the form.
    title.after(Object.assign(document.createElement('h1'), { textContent: 'References' }));
    expect(ask(general, 'First name').section).toBe('References');
  });

  it('leaves the start of a job or school to the user: it is not the day they can start', () => {
    open('personio');
    const row = (from: string, to: string) =>
      `<p><label>${from} <input type="date"></label></p><p><label>${to} <input type="date"></label></p>`;
    ask(general, 'Email')
      .element.closest('form')!
      .insertAdjacentHTML(
        'beforeend',
        `${row('Start date', 'End date')}${row('From', 'To')}<p><label>Start date <input type="date"></label></p>`,
      );
    expect(asked().filter((line) => line.startsWith('date'))).toEqual([
      'date (user) Start date',
      'date End date',
      'date (user) From',
      'date To',
      'date Start date',
    ]);
  });

  it('Personio: a star on the name’s title counts for both its boxes', () => {
    open('personio');
    expect(asked().slice(0, 4)).toEqual(['text* First', 'text* Last', 'text* Email', 'text Phone']);
    expect(ask(general, 'CV')).toMatchObject({ meaning: 'resume', required: true });
  });

  it('Jobvite: the date beside a signature is the user’s', () => {
    open('jobvite-page-2');
    expect(asked()).toEqual([
      'choice* Choose One',
      'text* Your Name',
      'date* (user) Today’s Date'.replace('’', "'"),
    ]);
  });

  it.each(FORMS)('%s: every question can be sent to Joblify, and has an id of its own', (name) => {
    open(name);
    const fields = general.fields();
    expect(fields.length).toBeGreaterThan(0);
    for (const { question, kind, required, options } of fields)
      expect(FormQuestion.safeParse({ question, kind, required, options }).success).toBe(true);
    expect(new Set(fields.map((field) => field.id)).size).toBe(fields.length);
    expect(general.fields().map((field) => field.id)).toEqual(fields.map((field) => field.id));
  });

  it.each(FORMS)('%s: nothing is said to be held by a form nobody touched', (name) => {
    open(name);
    const held = general.fields().filter((field) => general.read(field).length > 0);
    expect(held.map((field) => field.question)).toEqual([]);
  });

  it.each([
    ['breezy', 'Upload Resume'],
    ['jazzhr', 'Resume'],
    ['jobvite-page-1', 'Add Resume'],
    ['personio', 'CV'],
    ['pinpoint', 'Attach Résumé / CV'],
    ['recruitee', 'CV or resume'],
    ['rippling', 'CV'],
    ['teamtailor', 'Upload resume'],
  ])('%s: exactly one file box is for the CV', (name, question) => {
    open(name);
    const forResume = general.fields().filter((field) => field.meaning === 'resume');
    expect(forResume.map((field) => field.question)).toEqual([question]);
  });

  it('what the markup says a box is, whatever its label says', () => {
    open('recruitee');
    const meanings = general.fields().map((field) => field.meaning);
    expect(meanings.slice(0, 5)).toEqual(['full_name', 'email', 'phone', 'resume', 'cover_letter']);
  });
});

describe('what a page is', () => {
  it.each(FORMS)('%s is a form', async (name) => {
    open(name);
    expect(await general.ready(AbortSignal.timeout(5000))).toBe('form');
  });

  it('a closed JazzHR job says so', async () => {
    open('jazzhr-closed');
    expect(await general.ready(AbortSignal.timeout(5000))).toBe('job_closed');
  });

  it.each(['breezy-list', 'jazzhr-search', 'teamtailor-posting'])(
    '%s: search forms, lists and postings are no application form',
    (name) => {
      open(name);
      expect(general.fields()).toEqual([]);
      expect(kindWithoutForm()).toBe('no_form');
      expect(general.next()).toBeNull();
    },
  );

  it.each([
    ['job_closed', '<p>We are no longer accepting applications for this role.</p>'],
    ['job_closed', '<h1>This job is no longer available</h1>'],
    ['job_closed', '<p>The position you are looking for has been filled.</p>'],
    ['submitted', '<h2>Thank you for applying!</h2>'],
    ['submitted', '<p>Your application has been received.</p>'],
    ['sign_in', '<form><input type="email"><input type="password"></form>'],
    ['bot_check', '<p>Verify you are human by completing the action below.</p>'],
    ['no_form', '<p>Once this role has been filled we will remove this page.</p>'],
    ['no_form', '<p>If this job is no longer available, look at our other jobs.</p>'],
    ['no_form', '<p>When your application has been submitted you will get an email.</p>'],
    ['no_form', '<p>Our office is closed on Fridays.</p>'],
  ])('%s: %s', (kind, html) => {
    show(html);
    expect(kindWithoutForm()).toBe(kind);
  });

  it('questions outside any form element are still a form', () => {
    show(`<header><input name="q"></header><main id="apply"><label>Full name <input name="name"></label>
      <label>Email <input type="email" name="email"></label><label>CV <input type="file" name="cv"></label></main>`);
    expect(general.fields().map((field) => field.question)).toEqual(['Full name', 'Email', 'CV']);
  });

  it('a newsletter or contact form is not an application form', () => {
    show(`<form id="newsletter"><input type="email" name="email"><button>Subscribe</button></form>
      <form id="contact"><label>Name <input name="name"></label><label>Email <input type="email"></label>
      <label>Message <textarea></textarea></label><button>Send</button></form>`);
    expect(general.fields()).toEqual([]);
  });

  it('a form with a password box beside its questions is still a form, and the password the user’s', () => {
    show(`<form id="application"><label>Full name <input name="name"></label>
      <label>Email <input type="email" name="email"></label><label>CV <input type="file" name="cv"></label>
      <label>Password <input type="password"></label></form>`);
    expect(ask(general, 'Password').userOnly).toBe(true);
  });
});

describe('what a box is asked for', () => {
  const FORM = (boxes: string) =>
    show(`<form id="application"><label>Email <input type="email" name="email"></label>
      <input type="file" name="cv" aria-label="Resume/CV">${boxes}</form>`);
  const labelled = (label: string, box: string) =>
    `<div><label for="x">${label}</label>${box.replace('<input', '<input id="x"')}</div>`;

  it.each([
    'Enter your full name',
    'Select your country',
    'Type of contract you want',
    'Choose a start date',
    'Search radius',
    'Answer in one line',
  ])('a label is the question, also when it starts like a hint: %s', (label) => {
    FORM(labelled(label, '<input name="q">'));
    expect(ask(general, label).question).toBe(label);
  });

  it.each(['Select...', 'Please select', 'Type here', 'Enter text', 'Choose an option', 'Search'])(
    'a hint is no question: %s',
    (hint) => {
      FORM(`<div><p>Your pet</p><input name="q" aria-label="${hint}"></div>`);
      expect(ask(general, 'Your pet').meaning).toBeNull();
    },
  );

  it.each([
    ['Who can vouch for you?', '<input name="email_2" autocomplete="email">'],
    ['Person to notify', '<input name="contact_name">'],
    ['Emergency contact', '<input name="phone">'],
    ['Name of your referee', '<input name="name">'],
    ["Your manager's email", '<input type="email" name="email">'],
  ])('a label that asks for somebody else wins over the box’s name: %s', (label, box) => {
    FORM(labelled(label, box));
    expect(ask(general, label).meaning).toBeNull();
  });

  it('a label in a language we do not read leaves the box its name', () => {
    FORM(labelled('Puhelinnumero', '<input name="phone">'));
    expect(ask(general, 'Puhelinnumero').meaning).toBe('phone');
  });

  it.each([
    'Leave this field empty',
    'Leave this blank',
    'If you are human, leave this field blank.',
    'Please leave empty',
    'Do not fill in this field',
  ])('a box that must stay empty is no question: %s', (label) => {
    FORM(labelled(label, '<input name="website">'));
    expect(general.fields().map((field) => field.question)).toEqual(['Email', 'Resume/CV']);
  });

  it('a box that may stay empty is one', () => {
    FORM(labelled('Middle name (leave blank if you have none)', '<input name="q">'));
    expect(ask(general, 'Middle name').userOnly).toBe(false);
  });

  it('a box for something that is not the CV does not get it', () => {
    show(`<form id="application"><label>Email <input type="email" name="email"></label>
      <p><label for="p">Photo (not your CV)</label><input id="p" type="file"></p>
      <p><label for="o">Anything not in your resume</label><input id="o" type="file"></p>
      <p><label for="r">Resume/CV</label><input id="r" type="file"></p></form>`);
    const files = general.fields().filter((field) => field.kind === 'file');
    expect(files.map((field) => [field.question, field.meaning])).toEqual([
      ['Photo (not your CV)', null],
      ['Anything not in your resume', null],
      ['Resume/CV', 'resume'],
    ]);
  });

  it.each([
    'opacity: 0.01',
    'position: absolute; top: -5000px',
    'position: absolute; left: -9999px',
    'position: absolute; z-index: -1',
    'clip-path: inset(100%)',
    'clip-path: inset(50%)',
    'position: absolute; clip: rect(0px, 0px, 0px, 0px)',
    'position: absolute; clip: rect(1px, 1px, 1px, 1px)',
  ])('a box people cannot see is no question: %s', (style) => {
    FORM(`<div style="${style}"><label>Religion <input name="q"></label>
      <label>Date of birth <select name="r"><option>1990</option></select></label>
      <label><input type="checkbox" name="s">I have a disability</label></div>`);
    expect(general.fields().map((field) => field.question)).toEqual(['Email', 'Resume/CV']);
  });
});

describe('the buttons', () => {
  it.each([
    ['breezy', null, 'Submit Application'],
    ['jazzhr', null, 'Submit Application'],
    ['jobvite-page-1', 'Next', null],
    ['jobvite-page-2', 'Next', null],
    ['jobvite-page-3', null, 'Send Application'],
    ['personio', null, 'Submit Application'],
    ['pinpoint', null, 'Submit Application'],
    ['recruitee', null, 'Send'],
    ['rippling', null, 'Apply'],
  ])('%s: next is %s, submit is %s', (name, next, submit) => {
    open(name);
    const first = (button: HTMLElement | null) => button?.textContent?.trim() ?? null;
    if (next === null) expect(general.next()).toBeNull();
    else expect(first(general.next())).toMatch(new RegExp(`^${next}`));
    if (submit === null) expect(general.submit()).toBeNull();
    else expect(first(general.submit())).toMatch(new RegExp(`^${submit}`));
  });

  const FORM = (button: string, around = '') =>
    show(`<main>${around}<form id="application"><label>Email <input type="email"></label>
      <label>CV <input type="file" name="cv"></label>${button}</form></main>`);

  it.each(['submit', 'button'])(
    'a %s button that says it goes on is next, and not submit',
    (type) => {
      for (const words of ['Next', 'Continue', 'Save and continue', 'Proceed', 'Weiter']) {
        FORM(`<button type="${type}">${words}</button>`);
        expect(general.next()?.textContent, words).toBe(words);
        expect(general.submit(), words).toBeNull();
      }
    },
  );

  it('where the form can be sent there is no next page', () => {
    FORM('<button type="button">Next</button><button>Submit application</button>');
    expect(general.next()).toBeNull();
    expect(general.submit()?.textContent).toBe('Submit application');
  });

  it('a button that goes on with another account is not next', () => {
    FORM('<button type="button">Continue with LinkedIn</button>', '<p>Step 1 of 3</p>');
    expect(general.next()).toBeNull();
  });
});

describe('setting an answer', () => {
  it('a text box gets the text and the events a page listens for', async () => {
    open('breezy');
    const field = ask(general, 'Full Name');
    const heard: string[] = [];
    for (const name of ['input', 'change', 'focusout'])
      field.element.addEventListener(name, () => heard.push(name));
    expect(await fill(field, text('Sam Example'))).toEqual({ ok: true });
    expect(general.read(field)).toEqual(['Sam Example']);
    expect(heard).toEqual(['input', 'change', 'focusout']);
  });

  it('a list is set by an option’s words; its "no answer" line is no answer', async () => {
    open('jazzhr');
    const field = ask(general, 'What is your current U.S. work');
    expect(field.options).not.toContain('-- No answer --');
    expect(await fill(field, pick('Permanent Resident'))).toEqual({ ok: true });
    expect(general.read(field)).toEqual(['Permanent Resident']);
    expect(await fill(field, pick('Something else'))).toEqual({ ok: false, why: 'no_option' });
    expect(general.read(field)).toEqual(['Permanent Resident']);
  });

  it('checkboxes are ticked to exactly what was chosen', async () => {
    open('jazzhr');
    const field = ask(general, 'How many years of professional');
    await fill(field, pick('0-2 years', '5+ years'));
    expect(general.read(field)).toEqual(['0-2 years', '5+ years']);
    await fill(field, pick('2-5 years'));
    expect(general.read(field)).toEqual(['2-5 years']);
  });

  it('radios', async () => {
    open('recruitee');
    const field = ask(general, 'I confirm my availability');
    expect(await fill(field, pick('Yes'))).toEqual({ ok: true });
    expect(general.read(field)).toEqual(['Yes']);
  });

  it('of options that differ only by a sign, the one that is meant is chosen', async () => {
    show(`<form id="application"><label>Email <input type="email"></label><input type="file" name="cv">
      <label>Experience <select name="a"><option value="">Select</option><option>&lt;5 years</option>
        <option>&gt;5 years</option></select></label>
      <fieldset><legend>Pay</legend><label><input type="radio" name="b">$100,000</label>
        <label><input type="radio" name="b">€100,000</label></fieldset></form>`);
    expect(await fill(ask(general, 'Experience'), pick('>5 years'))).toEqual({ ok: true });
    expect(general.read(ask(general, 'Experience'))).toEqual(['>5 years']);
    expect(await fill(ask(general, 'Pay'), pick('€100,000'))).toEqual({ ok: true });
    expect(general.read(ask(general, 'Pay'))).toEqual(['€100,000']);
    expect(await fill(ask(general, 'Pay'), pick('£100,000'))).toEqual({
      ok: false,
      why: 'no_option',
    });
  });

  it('of several towns of one name none is taken, unless the user’s region tells', async () => {
    show(`<form id="application"><input type="file" name="cv"><label>Email <input type="email"></label>
      <div><label for="c">City</label><input id="c" role="combobox" aria-controls="l">
        <ul id="l" role="listbox" hidden></ul></div></form>`);
    const [box, list] = [document.querySelector('input#c')!, document.querySelector('ul')!];
    const towns = ['Springfield, MO, USA', 'Springfield, IL, USA'];
    const names = () => towns.map((town) => `<li role="option">${town}</li>`).join('');
    box.addEventListener('input', () => {
      list.innerHTML = names();
      list.hidden = false;
    });
    list.addEventListener('click', (event) => {
      (box as HTMLInputElement).value = (event.target as Element).textContent!;
      list.hidden = true;
    });
    document.body.addEventListener('mousedown', ({ target }) => {
      if (target !== box && !list.contains(target as Node)) list.hidden = true;
    });
    const living = (region: string | null): Answer => ({
      kind: 'text',
      text: 'Springfield, United States',
      place: { city: 'Springfield', region, country: 'US' },
    });
    expect(await fill(ask(general, 'City'), living('Illinois'))).toEqual({ ok: true });
    expect(general.read(ask(general, 'City'))).toEqual(['Springfield, IL, USA']);
    const without = await fill(ask(general, 'City'), living(null));
    expect(without).toEqual({ ok: false, why: 'no_option' });
  }, 20_000);

  it('a phone number that the box cuts is taken out again, for the user to give', async () => {
    show(`<form id="application"><label>Email <input type="email"></label><input type="file" name="cv">
      <label>Phone <input type="tel" name="phone"></label></form>`);
    const field = ask(general, 'Phone');
    const box = field.element as HTMLInputElement;
    box.addEventListener('input', () => (box.value = box.value.replace(/\D/g, '').slice(0, 10)));
    expect(await fill(field, text('+351 910 000 000'))).toEqual({ ok: false, why: 'refused' });
    expect(general.read(field)).toEqual([]);
    expect(await fill(field, text('+1 555 010 0199'))).toEqual({ ok: false, why: 'refused' });
  });

  it('a menu is opened and its item clicked', async () => {
    open('teamtailor');
    const trigger = document.querySelector<HTMLElement>('#trigger-dropdown-557adbd8')!;
    const menu = document.querySelector<HTMLElement>('#dropdown-557adbd8')!;
    // What the site's own script does.
    trigger.addEventListener('click', () => (menu.hidden = !menu.hidden));
    for (const item of menu.querySelectorAll<HTMLElement>('[role="menuitemradio"]'))
      item.addEventListener('click', () => {
        document.querySelector('#id_12160592_selected')!.textContent = item.textContent;
        menu.hidden = true;
      });
    const field = ask(general, 'How did you hear');
    const options = await general.options(field);
    expect(options).toContain('Referred by a friend or colleague');
    expect(menu.hidden).toBe(true);
    expect(general.read(field)).toEqual([]);
    expect(await fill(field, pick('Referred by a friend or colleague'))).toEqual({ ok: true });
    expect(general.read(field)).toEqual(['Referred by a friend or colleague']);
    expect(menu.hidden).toBe(true);
  });

  it('"Choose not to disclose" is an answer, not a list’s empty line', async () => {
    open('rippling');
    const field = ask(general, 'Gender');
    const trigger = document.querySelector<HTMLElement>('#field-59')!;
    const empty = trigger.textContent;
    expect(general.read(field)).toEqual([]);
    trigger.textContent = 'Choose not to disclose';
    expect(general.read(field)).toEqual(['Choose not to disclose']);
    trigger.textContent = empty;
    expect(general.read(field)).toEqual([]);
  });

  it('a phone number leaves out the code its own box already shows, and is not set beside another', async () => {
    open('rippling');
    const field = ask(general, 'Phone number');
    expect(await fill(field, text('+44 7700 900123'))).toEqual({ ok: true });
    expect(general.read(field)).toEqual(['7700900123']);
    expect(await fill(field, text('+49 1512 3456789'))).toEqual({ ok: false, why: 'refused' });
  });

  it('a date is written the way its box asks for', async () => {
    const date: Answer = { kind: 'date', date: '2027-02-01' };
    for (const [box, value] of [
      ['<input type="date">', '2027-02-01'],
      ['<input type="month">', '2027-02'],
      ['<input type="text" placeholder="DD/MM/YYYY">', '01/02/2027'],
      ['<input type="text" placeholder="mm-dd-yyyy">', '02-01-2027'],
      ['<input type="text" placeholder="TT.MM.JJJJ">', '01.02.2027'],
    ] as const) {
      show(`<form id="application"><label>Start ${box}</label>
        <label>Email <input type="email"></label><input type="file" name="cv"></form>`);
      const field = ask(general, 'Start');
      expect(field.kind).toBe('date');
      expect(await fill(field, date)).toEqual({ ok: true });
      expect(general.read(field)).toEqual([value]);
    }
  });

  it('a text longer than the box takes is refused, not cut', async () => {
    open('breezy');
    const field = ask(general, 'What is your Beli username');
    (field.element as HTMLInputElement).maxLength = 5;
    expect(await fill(field, text('sam.example'))).toEqual({ ok: false, why: 'refused' });
    expect(general.read(field)).toEqual([]);
  });

  it('the CV goes into its own box, and is still held when the page puts its name in the box’s place', async () => {
    open('teamtailor');
    const box = document.querySelector<HTMLInputElement>('#candidate_resume_remote_url')!;
    const given = vi.fn();
    box.addEventListener('change', () => {
      given([...box.files!].map((file) => file.name));
      const name = document.createElement('div');
      name.textContent = 'Sam_Example.pdf';
      box.replaceWith(name);
    });
    const field = ask(general, 'Upload resume');
    expect(await fill(field, { kind: 'resume' })).toEqual({ ok: true });
    expect(given).toHaveBeenCalledExactlyOnceWith(['Sam_Example.pdf']);
    const now = ask(general, 'Upload resume');
    expect(now.id).toBe(field.id);
    expect(general.read(now)).toEqual(['Sam_Example.pdf']);
  });

  it('an upload is over when the page’s spinner is gone, and refused when it says it failed', async () => {
    open('teamtailor');
    const box = document.querySelector<HTMLInputElement>('#candidate_resume_remote_url')!;
    const note = document.createElement('p');
    const spinner = Object.assign(document.createElement('i'), { className: 'spinner' });
    let over = false;
    box.addEventListener('change', () => {
      box.after(note, spinner);
      setTimeout(() => {
        over = true;
        note.textContent = 'Upload failed. Please try again.';
        spinner.remove();
      }, 80);
    });
    const result = await fill(ask(general, 'Upload resume'), { kind: 'resume' });
    expect(over).toBe(true);
    expect(result).toEqual({ ok: false, why: 'refused' });
  });

  it('an upload that the page says has failed is given up at once', async () => {
    open('teamtailor');
    const box = document.querySelector<HTMLInputElement>('#candidate_resume_remote_url')!;
    box.addEventListener('change', () => {
      const note = Object.assign(document.createElement('p'), { textContent: 'Failed to fetch' });
      box.after(note);
      Object.defineProperty(box, 'files', { value: [] }); // the page empties the box
    });
    const before = performance.now();
    const result = await fill(ask(general, 'Upload resume'), { kind: 'resume' });
    expect(result).toEqual({ ok: false, why: 'refused' });
    expect(performance.now() - before).toBeLessThan(1000);
  });

  it('a form that fills itself from the CV gets the CV before anything else', () => {
    open('rippling');
    expect(general.order(ask(general, 'CV'))).toBeLessThan(general.order(ask(general, 'Email')));
    open('breezy');
    expect(general.order(ask(general, 'Upload Resume'))).toBe(0);
  });
});
