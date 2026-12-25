import type { Field, PageKind, Site } from '../form/types';
import { quiet, until } from '../form/wait';
import { fillWidget, noteChosen, readWidget, readsCv, stemOf } from './general/fill';
import { listOptions } from './general/list';
import { applicationForm, kindWithoutForm, saysSubmitted } from './general/page-kind';
import { nextButton, submitButton } from './general/pages';
import { drawn, textOf } from './general/visible';
import { type Widget, widgetsOf } from './general/widgets';

/**
 * Any ordinary web form, read from its markup alone. Used where no adapter knows the site, so it
 * would rather leave a field, or say no_form, than guess.
 */

/** How long a page without a form gets to show one after it has loaded. */
const SOON_MS = 1000;
const FORM_MS = 5000;
/** How long a form on the page waits for the rest of it: scripts first, then pictures and trackers. */
const TAKEOVER_MS = 1000;
const LOAD_MS = 15_000;

/** The widgets behind the fields given out, for as long as the page keeps their elements. */
const widgetOf = new WeakMap<Field, Widget>();
/** Files we put in a box that the page then took away: the page shows their names instead. */
const uploads = new Map<string, Upload>();

interface Upload {
  field: Field;
  box: HTMLInputElement;
  around: HTMLElement;
  stem: string;
  name: string;
}

const shows = ({ around, stem }: Upload) => drawn(around) && textOf(around).includes(stem);

function widgets(): Widget[] {
  const form = applicationForm();
  const found = form === null ? [] : widgetsOf(form);
  // A box that took our file is the same question still, though the page now names it by the file.
  for (const widget of found) {
    if (widget.type !== 'file') continue;
    for (const { field, box, around } of uploads.values())
      if (widget.box === box || (!box.isConnected && around.contains(widget.box)))
        widget.field = { ...field, element: widget.field.element };
  }
  return found;
}

/** The field's widget as the page has it now. */
function current(field: Field): Widget | null {
  const known = widgetOf.get(field);
  if (known && known.field.element.isConnected) return known;
  return widgets().find((widget) => widget.field.id === field.id) ?? null;
}

async function ready(signal: AbortSignal): Promise<PageKind> {
  document.addEventListener('change', noteChosen, { capture: true });
  const loaded = () => (document.readyState === 'complete' ? true : null);
  // Not longer than it takes a slow picture: the form may be there long before.
  await until(
    () => loaded() ?? (document.readyState !== 'loading' && applicationForm() ? true : null),
    LOAD_MS,
    signal,
  );
  if ((await until(applicationForm, SOON_MS, signal)) === null) {
    const kind = signal.aborted ? 'no_form' : kindWithoutForm();
    if (kind === 'job_closed' || kind === 'submitted') return kind;
    if ((await until(applicationForm, FORM_MS, signal)) === null)
      return signal.aborted ? 'no_form' : kindWithoutForm();
  }
  // Values set before a page's code has taken over the server's markup are lost: wait for it.
  await until(loaded, TAKEOVER_MS, signal);
  await quiet(200, 2000, signal);
  return applicationForm() === null ? 'no_form' : 'form';
}

export const general: Site = {
  name: 'general',
  ready,
  // Adding rows means pressing buttons of unknown effect.
  openRows: () => Promise.resolve(),
  fields() {
    const fields = widgets().map((widget) => {
      widgetOf.set(widget.field, widget);
      return widget.field;
    });
    for (const [id, upload] of uploads) {
      const gone = !fields.some((other) => other.id === id);
      if (gone && shows(upload)) fields.push({ ...upload.field, element: upload.around });
    }
    return fields;
  },
  async options(field) {
    const widget = current(field);
    if (widget === null) return [];
    return widget.type === 'list' ? listOptions(widget) : field.options;
  },
  async fill(field, answer, resume) {
    const widget = current(field);
    if (widget === null) return { ok: false, why: 'refused' };
    const result = await fillWidget(widget, answer, resume);
    if (result.ok && widget.type === 'file' && resume !== null)
      uploads.set(field.id, {
        field,
        box: widget.box,
        around: widget.around,
        stem: stemOf(resume.fileName),
        name: resume.fileName,
      });
    return result;
  },
  read(field) {
    const upload = uploads.get(field.id);
    const widget = current(field);
    const held = widget === null ? [] : readWidget(widget);
    if (held.length > 0 || !upload) return held;
    return shows(upload) ? [upload.name] : [];
  },
  // A form that says it reads the CV fills boxes from it: that comes first, alone.
  order(field) {
    const widget = field.meaning === 'resume' ? current(field) : null;
    return widget !== null && readsCv(widget) ? -1 : 0;
  },
  next() {
    const form = applicationForm();
    return form === null ? null : nextButton(form);
  },
  submit() {
    const form = applicationForm();
    const button = form === null ? null : submitButton(form);
    return button !== null && drawn(button) ? button : null;
  },
  submitted: saysSubmitted,
};
