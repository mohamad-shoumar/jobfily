import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { bar, openForm } from './autofill.js';
import { Account, type ExtensionBrowser, expect, test } from './fixture.js';
import { type RealForm, realForm } from './real-forms.js';

// The pictures for the extension's Chrome Web Store listing: saved copies of real forms filled for
// the made-up Sam Example, at the store's size (1280x800), and its small promo tile (440x280). Runs
// only when E2E_STORE_SHOTS_DIR names the folder to write them to; it checks nothing a test elsewhere
// does not.

const dir = process.env.E2E_STORE_SHOTS_DIR;
test.skip(!dir, 'set E2E_STORE_SHOTS_DIR to take the store screenshots');
test.setTimeout(240_000);

const STORE = { width: 1280, height: 800 };

/** Sam Example's answers, as in apps/extension/src/answers/made-up.ts. */
const SAM = {
  home: {
    street: '12 Example Street',
    country: 'GB',
    city: 'London',
    region: 'England',
    postalCode: 'N1 1AA',
    timeZone: 'Europe/London',
  },
  contact: {
    fullName: 'Sam Example',
    phone: '+44 7700 900123',
    linkedin: 'https://www.linkedin.com/in/sam-example-0000',
    github: 'https://github.com/sam-example-0000',
    website: 'https://sam.example.com',
  },
  citizenships: ['GB'],
  workCountries: [
    { country: 'GB', authorized: true, needsSponsorship: false },
    { country: 'US', authorized: false, needsSponsorship: true },
    { country: 'DE', authorized: false, needsSponsorship: true },
  ],
  work: {
    onsite: true,
    relocate: false,
    noticePeriod: 'one_month',
    travel: 'some',
    contractorOk: true,
  },
  background: { clearance: false, adjustments: 'no', over18: true },
  pay: {
    currency: 'GBP',
    period: 'year',
    ask: 65000,
    floor: 55000,
    current: null,
    currentBenefits: null,
  },
  voluntary: {
    gender: 'prefer_not',
    pronouns: 'they/them',
    transgender: 'prefer_not',
    orientation: 'prefer_not',
    ethnicity: 'prefer_not',
    hispanicOrLatino: 'prefer_not',
    disability: 'prefer_not',
    veteran: 'prefer_not',
  },
};

/** Sam's work history, as made-up as the rest of Sam. */
const WORK_HISTORY = {
  work: [
    {
      company: 'Example Software Ltd',
      title: 'Software Engineer',
      location: 'London, UK',
      start: '2022-03',
      end: null,
      current: true,
      description:
        'Built and ran TypeScript and PostgreSQL services for an online bookings product.',
    },
  ],
  education: [
    {
      school: 'University of Example',
      degree: 'Bachelor of Science',
      field: 'Computer Science',
      start: '2017-09',
      end: '2020-06',
    },
  ],
};

/** The forms to show, in the order of the shots. */
const FORMS: [string, RealForm][] = [
  ['1-greenhouse', realForm('greenhouse', 'navvis-4940422101')],
  ['2-lever', realForm('lever', 'keyloop')],
  ['3-ashby', realForm('ashby', 'ramp')],
];

/**
 * The saved copies have none of their site's styles, so a plain one is put in: a column in the middle,
 * clear of the extension's bar on the right.
 */
const PLAIN = `<style>
  html { background: #fff; }
  body { max-width: 600px; margin: 0 auto 0 300px; padding: 24px; color: #1f2328;
    font: 15px/1.5 -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }
  img, svg { display: none; }
  /* What the sites' scripts show one at a time: a list that is open, the CV upload's messages. */
  [role=listbox], [class^=resume-upload-]:not(.resume-upload-label), [data-state=hidden],
  .iti__a11y-text, .iti__hide { display: none !important; }
  ul, ol { list-style: none; padding: 0; }
  h1 { font-size: 26px; line-height: 1.25; }
  label { display: block; font-weight: 600; margin-top: 12px; }
  input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, select {
    display: block; width: 100%; box-sizing: border-box; margin: 4px 0 8px; padding: 8px 10px;
    border: 1px solid #c9ced6; border-radius: 6px; font: inherit; background: #fff; }
</style>`;

async function shoot(page: Page, name: string) {
  await page.setViewportSize(STORE);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.screenshot({ path: join(dir!, `${name}.png`) });
}

/** Scrolls the form so its first filled box, Sam's name, is near the top. */
const toFilled = (page: Page) =>
  page.evaluate(() => {
    const boxes = Array.from(document.querySelectorAll<HTMLInputElement>('input'));
    const name = boxes.find((box) => box.value.startsWith('Sam'));
    if (!name) return;
    scrollTo(0, scrollY + name.getBoundingClientRect().top - 110);
  });

test('the Chrome Web Store screenshots', async ({ extension, sites }) => {
  const page = extension.context.pages()[0]!;
  // A new database each run, so the same address every time.
  const account = await Account.create(page, extension, 'sam@example.com');
  await account.api('PATCH', '/me/profile', { answers: SAM });
  await account.api('PUT', '/me/work-history', WORK_HISTORY);
  const browser: ExtensionBrowser = { ...extension, email: account.email };

  for (const [name, form] of FORMS) {
    const job = await account.jobOf(form);
    sites.serve({ ...form.pages, [form.address]: `${form.pages[form.address]}${PLAIN}` });
    sites.nextFormsAre(form.address);
    const tab = await openForm(browser, job);
    await tab.setViewportSize(STORE);
    await expect(bar(tab)).toContainText(/filled/, { timeout: 60_000 });
    await toFilled(tab);
    await tab.waitForTimeout(500);
    await shoot(tab, name);
  }

  const tracker = await account.openTracker(browser);
  await tracker.bringToFront();
  await expect(tracker.getByText(/filled/i).first()).toBeVisible({ timeout: 30_000 });
  await shoot(tracker, '4-tracker');
});

test('the small promo tile', async ({ page }) => {
  const icon = readFileSync(
    fileURLToPath(new URL('../../../apps/extension/icons/128.png', import.meta.url)),
  ).toString('base64');
  await page.setViewportSize({ width: 440, height: 280 });
  await page.setContent(`<!doctype html><html><body style="margin:0">
    <div style="width:440px;height:280px;box-sizing:border-box;padding:36px;display:flex;
      flex-direction:column;justify-content:center;gap:16px;background:#f6f3ee;color:#1d1b18;
      font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
      <div style="display:flex;align-items:center;gap:16px">
        <img src="data:image/png;base64,${icon}" width="64" height="64" alt="">
        <div style="font-size:40px;font-weight:700;letter-spacing:-0.5px">Joblify</div>
      </div>
      <div style="font-size:21px;line-height:1.35">Fills job applications from your profile.<br>You press Submit.</div>
    </div></body></html>`);
  await page.screenshot({ path: join(dir!, 'promo-small-440x280.png') });
});
