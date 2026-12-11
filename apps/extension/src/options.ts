import { JobfilyApi } from './api';
import { ORIGIN, openConnection } from './chrome';
import { chromeBrowser } from './fill/browser';
import type { ToWorker } from './fill/messages';
import { hasOffer } from './fill/run';
import { Runs } from './fill/runs';
import type { Note, Run } from './fill/stored';
import { jobName } from './fill/words';
import { OTHER_SITES } from './manifest';
import { COLORS, DARK_COLORS } from './page/colors';
import { el, redraw } from './page/dom';
import { askView, OFFER_STYLES, offerView } from './page/offer';
import { sessionStore } from './page/store';
import { answerKey, toSave } from './page/typed';

const sheet = new CSSStyleSheet();
sheet.replaceSync(`
:root { color-scheme: light dark; ${COLORS} font: 16px/1.5 system-ui, sans-serif; }
@media (prefers-color-scheme: dark) { :root { ${DARK_COLORS} } }
body { margin: 0; padding: 2rem 1rem; background: var(--back); color: var(--text); }
main { max-width: 36rem; margin: 0 auto; }
h1 { display: flex; align-items: center; gap: .6rem; font-size: 1.5rem; }
h2 { font-size: 1.125rem; margin: 0 0 .25rem; }
h3 { font-size: 1rem; margin: 0; }
main > section, .waiting { margin-top: 1.5rem; padding-top: 1rem; border-top: 1px solid var(--line); }
p { margin: .25rem 0 .75rem; }
button { font: inherit; cursor: pointer; padding: .5rem 1rem; border-radius: 12px; border: 1px solid var(--border); background: none; color: inherit; }
button.main { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
button:disabled { opacity: .5; cursor: default; }
:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }
${OFFER_STYLES}`);
document.adoptedStyleSheets = [sheet];

const element = (id: string) => document.getElementById(id)!;
const UNREACHABLE = 'Could not reach Jobfily. Check your internet connection and try again.';

function account(): void {
  const status = element('status');
  const connect = element('connect');
  const disconnect = element('disconnect');
  const connection = openConnection();
  const api = new JobfilyApi(
    ORIGIN,
    async (refused) => (await connection).accessToken(refused),
    fetch,
  );

  /** Asks Jobfily, so a connection it has ended shows as not connected. */
  async function show(): Promise<void> {
    let connected: boolean;
    try {
      const email = await api.account();
      connected = email !== null;
      status.textContent = connected
        ? `Connected to your Jobfily account, ${email}.`
        : 'Not connected to a Jobfily account.';
    } catch {
      connected = true;
      status.textContent = UNREACHABLE;
    }
    connect.hidden = connected;
    disconnect.hidden = !connected;
  }

  connect.addEventListener('click', async () => {
    try {
      await chrome.tabs.create({ url: await (await connection).begin() });
    } catch {
      status.textContent = UNREACHABLE;
    }
  });
  disconnect.addEventListener('click', async () => {
    await (await connection).disconnect();
    await show();
  });
  // Connected or disconnected elsewhere (the consent page's tab): show it here too.
  chrome.storage.local.onChanged.addListener(() => void show());
  void show();
}

/** Chrome asks the user itself, and only after a click on a page of the extension. */
function otherSites(): void {
  const origins = [OTHER_SITES];
  const allow = element('allow');
  const forbid = element('forbid');
  const show = async () => {
    const allowed = await chrome.permissions.contains({ origins });
    element('allowed').textContent = allowed
      ? 'You allow it on other job sites too.'
      : 'It may not read or fill any other site.';
    allow.hidden = allowed;
    forbid.hidden = !allowed;
  };
  allow.addEventListener('click', () => void chrome.permissions.request({ origins }));
  forbid.addEventListener('click', () => void chrome.permissions.remove({ origins }));
  chrome.permissions.onAdded.addListener(() => void show());
  chrome.permissions.onRemoved.addListener(() => void show());
  void show();
}

/**
 * What a form left open: whether the application went through, and answers to save. For a form whose
 * tab is closed, or on a page where the extension may not show its bar (it has no address for us).
 */
function waiting(): void {
  const runs = new Runs(sessionStore);
  const failed = new Set<string>();
  const tell = (message: ToWorker) =>
    chrome.runtime.sendMessage<ToWorker, unknown>(message).catch(() => null);

  const settle = async (run: Run, note: Note) => {
    const settled = [...note.settled, ...note.typed.map(answerKey)];
    await runs.keepNote(run.id, { ...note, typed: [], ready: false, settled });
    await tell({ type: 'settled', run: run.id });
  };
  const went = async (run: Run, yes: boolean) => {
    const done = await tell({ type: yes ? 'applied' : 'not_applied', run: run.id });
    if (yes && !done) failed.add(run.id);
    await show();
  };
  const save = async (run: Run, note: Note) => {
    if (await tell({ type: 'save', run: run.id, answers: toSave(note.typed) })) {
      failed.delete(run.id);
      await settle(run, note);
    } else failed.add(run.id);
    await show();
  };

  let latest = 0;
  async function show(): Promise<void> {
    const mine = ++latest;
    const open: HTMLElement[] = [];
    for (const run of await runs.all()) {
      const barShows =
        run.tabId !== null && !run.away && (await chromeBrowser.addressOf(run.tabId)) !== '';
      if (barShows) continue;
      const note = await runs.note(run.id);
      if (!run.asking && !hasOffer(note)) continue;
      const about = el(
        'section',
        { className: 'waiting' },
        el('h2', { textContent: jobName(run) }),
        failed.has(run.id) && el('p', { role: 'alert', textContent: UNREACHABLE }),
        run.asking && askView({ yes: () => void went(run, true), no: () => void went(run, false) }),
        hasOffer(note) &&
          offerView(note.typed, run.company, {
            change: (typed) => void runs.keepNote(run.id, { ...note, typed }),
            save: () => void save(run, note),
            dismiss: () => void settle(run, note),
          }),
      );
      about.setAttribute('aria-label', jobName(run));
      open.push(about);
    }
    // A later change is being drawn already.
    if (mine !== latest) return;
    const part = element('waiting');
    redraw(part, () => part.replaceChildren(...open));
  }
  chrome.storage.session.onChanged.addListener(() => void show());
  // The form's tab may have gone to another page since.
  window.addEventListener('focus', () => void show());
  void show();
}

account();
otherSites();
waiting();
