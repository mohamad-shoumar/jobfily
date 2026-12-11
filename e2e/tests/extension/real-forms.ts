import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { SITE } from './autofill.js';

/**
 * The site adapters' copies of real pages, shown at their own site's name. Their scripts were taken
 * out when they were saved, so the little of them that a fill waits for is put back here, made up.
 */
const FIXTURES = fileURLToPath(
  new URL('../../../apps/extension/src/sites/__fixtures__', import.meta.url),
);

interface Place {
  /** Where the site shows its forms, and what its address of one ends in. */
  at: string;
  end?: string;
  /** An address its script asks something of. */
  asks?: string;
  script: string;
}
const PLACES: Record<string, Place> = {
  general: { at: `${SITE}/apply`, script: '' },
  greenhouse: {
    at: 'job-boards.greenhouse.io/example/jobs',
    asks: 'job-boards.greenhouse.io/uncacheable_attributes/presigned_fields',
    // Asks for its upload addresses once it listens, and shows a file by its name.
    script: `fetch('/uncacheable_attributes/presigned_fields');
      addEventListener('change', ({ target }) => {
        const name = target.files?.[0]?.name;
        if (name) target.closest('.file-upload').innerHTML = '<div class="file-upload__filename"><p>' + name + '</p></div>';
      });`,
  },
  lever: {
    at: 'jobs.lever.co/example',
    end: '/apply',
    // The messages about the CV's upload go away when there is no file to read.
    script: `document.querySelector('#resume-upload-input')?.addEventListener('change', () =>
      document.querySelectorAll('.resume-upload-working').forEach((e) => (e.style.display = 'none')));`,
  },
  workable: {
    at: 'apply.workable.com/example/j',
    end: '/apply/',
    // Shows an uploaded file by its name.
    script: `addEventListener('change', ({ target }) => {
        const name = target.files?.[0]?.name;
        if (!name) return;
        const block = target.closest('[data-ui="section-fields"] > *');
        block.insertAdjacentHTML('beforeend', '<span data-id="filename">' + name + '</span><a data-action="view">View</a>');
      });`,
  },
  ashby: {
    at: 'jobs.ashbyhq.com/example',
    end: '/application',
    asks: 'jobs.ashbyhq.com/api/non-user-graphql',
    // Sends each answer as it changes.
    script: `const call = (op) => fetch('/api/non-user-graphql?op=' + op);
      const told = new Map();
      addEventListener('focusout', ({ target }) => {
        if (!target.value || told.get(target) === target.value) return;
        told.set(target, target.value);
        call('ApiSetFormValue');
      });
      addEventListener('click', ({ target }) => target.closest('[data-option], [type=radio], [type=checkbox]') && call('ApiSetFormValue'));
      addEventListener('change', async ({ target }) => {
        const name = target.files?.[0]?.name;
        if (!name) return;
        target.insertAdjacentHTML('afterend', '<p class="ashby-application-form-input-file-item-name">' + name + '</p>');
        await call('ApiCreateFileUploadHandle');
        call('ApiSetFormValueToFile');
      });`,
  },
};

export interface RealForm {
  /** Its file: "lever/keyloop". */
  name: string;
  address: string;
  /** The posting it is on its job site; null on any other site, whose forms have no id we know. */
  posting: { ats: string; externalId: string } | null;
  /** What to serve: the form, and what its script asks for. */
  pages: Record<string, string>;
}

export function realForm(site: string, file: string): RealForm {
  const { at, end = '', asks, script } = PLACES[site]!;
  const html = readFileSync(join(FIXTURES, site, `${file}.html`), 'utf8');
  const address = `${at}/${file}${end}`;
  return {
    name: `${site}/${file}`,
    address,
    posting: site === 'general' ? null : { ats: site, externalId: file },
    pages: { [address]: `${html}<script>{${script}}</script>`, ...(asks && { [asks]: '{}' }) },
  };
}

/** Every copy there is. */
export const realForms = (): RealForm[] =>
  readdirSync(FIXTURES)
    .filter((site) => site in PLACES)
    .flatMap((site) =>
      readdirSync(join(FIXTURES, site))
        .filter((file) => file.endsWith('.html'))
        .map((file) => realForm(site, file.replace('.html', ''))),
    );
