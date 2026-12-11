/**
 * Made-up forms, for what no real form we have seen does (several pages, a bot check before the form,
 * a sign-in wall) and for traps. The copies of real forms are the site adapters' fixtures.
 */

const page = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><title>${title}</title></head><body><h1>${title}</h1>${body}</body></html>`;

const text = (id: string, label: string, required = true) =>
  `<p><label for="${id}">${label}</label><br>
   <input id="${id}" name="${id}" type="text" ${required ? 'required' : ''}></p>`;

export const CV = `<p><label for="resume">Resume/CV</label><br>
  <input id="resume" name="resume" type="file" required></p>`;
const ABOUT_YOU =
  text('first_name', 'First Name') + text('last_name', 'Last Name') + text('email', 'Email');
export const NOTICE = 'How long is your notice period in weeks?';
export const WHY = 'Why do you want to work with us?';
const QUESTIONS =
  text('notice', NOTICE) +
  `<p><label for="why">${WHY}</label><br><textarea id="why" name="why" required></textarea></p>`;
const SUBMIT = '<p><button type="submit" id="send">Submit application</button></p>';

const form = (action: string, inside: string) =>
  `<form method="post" action="${action}" enctype="multipart/form-data">${inside}</form>`;

export const sent = page('Thank you for applying', '<p>Your application has been received.</p>');

/** Two questions are left for the user; submitting leads to `to`. */
export const onePage = (to = '/sent') =>
  page('Backend Engineer', form(to, ABOUT_YOU + CV + QUESTIONS + SUBMIT));

/** Nothing is left for the user. */
export const easyPage = page('Backend Engineer', form('/sent', ABOUT_YOU + CV + SUBMIT));

/** Two pages with an address each, joined by a Next button that only navigates. */
export const firstOfTwo = (next: string) =>
  page(
    'Backend Engineer: step 1 of 2',
    `<form>${ABOUT_YOU}<button type="button" id="next" onclick="location.href='${next}'">Next</button></form>`,
  );
export const secondOfTwo = page('Backend Engineer: step 2 of 2', form('/sent', CV + SUBMIT));

/** The site asks whether you are human before it shows the form. */
export const botCheck = page(
  'Just a moment...',
  `<div class="g-recaptcha" data-captcha style="width:300px;height:80px">
     <iframe title="reCAPTCHA" style="width:300px;height:78px"></iframe></div>
   <p>Verify you are human to go on.</p>
   <p><button type="button" id="human" onclick="location.reload()">I am human</button></p>`,
);

export const signIn = page(
  'Sign in',
  `<form method="post" action="/login">${text('user', 'Email')}
   <p><label for="pass">Password</label> <input id="pass" type="password"></p>
   <button type="submit">Sign in</button></form>`,
);

const HIDDEN = {
  squeezed: 'height:0;overflow:hidden',
  faint: 'opacity:0.01',
  clipped: 'clip-path:inset(100%)',
  for_readers: 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)',
  above: 'position:absolute;top:-5000px',
  beside: 'position:absolute;left:-9999px',
  behind: 'position:absolute;top:0;left:0;z-index:-1',
  shrunk: 'transform:scale(0)',
};
/** Boxes that nobody sees, each hidden in its own way, and one that has to be scrolled to. */
export const hiddenBoxes = page(
  'Backend Engineer',
  `<div style="height:300px;overflow:hidden"><div style="height:100%;overflow:auto">${form(
    '/sent',
    ABOUT_YOU +
      CV +
      Object.entries(HIDDEN)
        .map(([how, style]) => `<div style="${style}">${text(how, 'Full name', false)}</div>`)
        .join('') +
      `<div style="height:2000px"></div>${text('scrolled_to', 'Full name')}` +
      SUBMIT,
  )}</div></div>`,
);

/** A form in a pop-up that closes on a press outside it, with a list that opens. */
export const inPopUp = page(
  'Backend Engineer',
  `<div id="pop" role="dialog" style="border:1px solid">${form(
    '/sent',
    `${ABOUT_YOU}${CV}<div id="pick"><span id="from-l">Where did you hear of us?</span>
     <button type="button" id="from" aria-haspopup="listbox" aria-required="true" aria-labelledby="from-l">Select...</button>
     <ul id="list" role="listbox" hidden><li role="option">A friend</li><li role="option">An ad</li></ul></div>${SUBMIT}`,
  )}</div>
  <script>
    const [pop, pick, list] = ['pop', 'pick', 'list'].map((id) => document.getElementById(id));
    document.getElementById('from').addEventListener('click', () => (list.hidden = !list.hidden));
    document.addEventListener('mousedown', ({ target }) => {
      if (!pop.contains(target)) pop.remove();
      if (!pick.contains(target)) list.hidden = true;
    });
  </script>`,
);

export const closedJob = page('Backend Engineer', '<p>This job is no longer available.</p>');
export const noForm = page('About us', '<p>We make things.</p>');

/** Everything that would send a form when a filler is careless. */
export const traps = {
  /** "Next" is the form's submit button. */
  nextSubmits: page(
    'Trap: Next submits',
    form('/sent', `${ABOUT_YOU}<button type="submit" id="go">Next</button>`),
  ),
  /** The last page's button says "Next", and sends by script. */
  nextSends: page(
    'Trap: Next sends by script',
    `<form action="/sent" method="post" id="f">${ABOUT_YOU}
     <button type="button" onclick="document.getElementById('f').submit()">Next</button></form>`,
  ),
  /** "Next" sends with fetch, which no form event tells of. */
  nextFetches: page(
    'Trap: Next sends with fetch',
    `<form action="/sent" method="post">${ABOUT_YOU}${CV}<button type="button"
     onclick="fetch('/sent', { method: 'POST', body: new FormData(this.form) })">Next</button></form>`,
  ),
  /** The only page of its form; the "Page 1 of 4" is of a list beside it. */
  continueSubmits: page(
    'Trap: Continue submits',
    `<main>${form('/sent', `${ABOUT_YOU}${CV}<button type="submit">Continue</button>`)}
     <h2>Similar jobs</h2><p>Page 1 of 4</p></main>`,
  ),
  /** The first page makes an account, and does not mark that it wants a password. */
  makesAccount: page(
    'Create your account to apply: step 1 of 4',
    form(
      '/sent',
      `${text('first_name', 'First Name')}${text('email', 'Email')}
       <p><label for="pass">Password</label> <input id="pass" name="pw" type="password"></p>
       <button type="submit">Continue</button>`,
    ),
  ),
  /** Enter in any field sends the form, and so does leaving the last one. */
  enterSends: page(
    'Trap: Enter sends',
    `${form('/sent', ABOUT_YOU + CV + SUBMIT)}
     <script>document.querySelector('form').addEventListener('keydown', (e) => e.key === 'Enter' && e.currentTarget.submit())</script>`,
  ),
  /** The form sends itself as soon as it is complete. */
  sendsItself: page(
    'Trap: sends itself',
    `${form('/sent', ABOUT_YOU + SUBMIT)}
     <script>document.querySelector('form').addEventListener('change', (e) => e.currentTarget.checkValidity() && e.currentTarget.requestSubmit())</script>`,
  ),
  /** The upload button is a submit button without a word that says so. */
  wordless: page(
    'Trap: a submit button with no words',
    form('/sent', `${ABOUT_YOU}${CV}<input type="submit" value="→">`),
  ),
  /** The form sends itself by script once the email is in, which tells no listener of the page. */
  submitsByScript: page(
    'Trap: a script sends the form',
    `${form('/sent', ABOUT_YOU + CV + SUBMIT)}
     <script>document.querySelector('form').addEventListener('change', (e) =>
       document.getElementById('email').value && HTMLFormElement.prototype.submit.call(e.currentTarget))</script>`,
  ),
};
