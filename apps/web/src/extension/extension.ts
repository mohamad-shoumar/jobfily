import {
  EXTENSION_ID,
  EXTENSION_NEWS,
  ExtensionAccount,
  ExtensionAutofill,
  ExtensionConnect,
  ExtensionFinished,
  ExtensionHello,
  type ExtensionRequest,
} from '@jobfily/shared';
import { EXTENSION_STORE_ID } from '../site';

/** chrome.runtime as a web page sees it: there only when an installed extension lets this site in. */
interface PageRuntime {
  sendMessage?: (extensionId: string, message: ExtensionRequest) => Promise<unknown>;
  connect?: (extensionId: string, options: { name: string }) => NewsPort;
}

interface NewsPort {
  onMessage: { addListener(heard: () => void): void };
  onDisconnect: { addListener(ended: () => void): void };
}

const pageRuntime = () => (globalThis as { chrome?: { runtime?: PageRuntime } }).chrome?.runtime;

/** A sleeping extension wakes in well under this. */
const HELLO_WITHIN_MS = 2000;
/** The extension may ask the api before it answers anything else. */
const ANSWER_WITHIN_MS = 20_000;

/** The ids a copy of the extension may have: the store's first, then the one built from source. */
const IDS = EXTENSION_STORE_ID === null ? [EXTENSION_ID] : [EXTENSION_STORE_ID, EXTENSION_ID];

/** The id of the copy that last answered hello; null before that, or when none did. */
let found: string | null = null;

/** One copy's answer; null when it is not installed, is switched off, or says nothing in time. */
async function send(id: string, message: ExtensionRequest, withinMs: number): Promise<unknown> {
  const runtime = pageRuntime();
  if (!runtime?.sendMessage) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), withinMs);
  });
  try {
    // Rejects at once when another extension lets this site in but this copy is not there.
    return await Promise.race([runtime.sendMessage(id, message), late]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Says hello to every id at once and keeps the first in IDS that answers, so a request goes to one
 * copy only, even when both are installed.
 */
async function locate(): Promise<ExtensionHello | null> {
  const answers = await Promise.all(IDS.map((id) => send(id, { type: 'hello' }, HELLO_WITHIN_MS)));
  const hellos = answers.map((answer) => ExtensionHello.safeParse(answer).data ?? null);
  const at = hellos.findIndex((hello) => hello !== null);
  found = at === -1 ? null : IDS[at]!;
  return at === -1 ? null : hellos[at]!;
}

/** The answer of the copy found; null without one. */
async function ask(message: ExtensionRequest, withinMs: number): Promise<unknown> {
  if (found === null) await locate();
  return found === null ? null : send(found, message, withinMs);
}

/** The Joblify extension in this browser; null without one. */
export async function findExtension(): Promise<ExtensionHello | null> {
  return locate();
}

/**
 * Whether the extension is connected to this account; null without an extension, or when it could not
 * ask the api.
 */
export async function isConnectedTo(email: string): Promise<boolean | null> {
  const answer = await ask({ type: 'account', email }, ANSWER_WITHIN_MS);
  return ExtensionAccount.safeParse(answer).data?.connected ?? null;
}

/** Where to send this tab to connect the extension; null when it could not start. */
export async function startConnecting(): Promise<string | null> {
  const answer = await ask({ type: 'connect' }, ANSWER_WITHIN_MS);
  return ExtensionConnect.safeParse(answer).data?.url ?? null;
}

/** Hands the user's answer on the consent page to the extension; "absent" when it does not reply. */
export async function finishConnecting(
  url: string,
): Promise<ExtensionFinished['result'] | 'absent'> {
  const answer = await ask({ type: 'finish_connecting', url }, ANSWER_WITHIN_MS);
  return ExtensionFinished.safeParse(answer).data?.result ?? 'absent';
}

/**
 * Has the extension open this job's form and fill it for the account signed in here; "no_answer" when
 * it does not reply.
 */
export async function startAutofill(
  jobId: string,
  email: string,
): Promise<ExtensionAutofill['result'] | 'no_answer'> {
  const answer = await ask({ type: 'autofill', jobId, email }, ANSWER_WITHIN_MS);
  return ExtensionAutofill.safeParse(answer).data?.result ?? 'no_answer';
}

let listening = false;
let listener = () => {};

/**
 * Calls `heard` each time the api knows more about a fill, until Chrome stops the extension (after
 * some idle time): asked for again at each fill. Only the last one who asked is told. Heard from the
 * copy found, so only after the page has found one.
 */
export function onExtensionNews(heard: () => void): void {
  listener = heard;
  if (listening || found === null) return;
  const port = pageRuntime()?.connect?.(found, { name: EXTENSION_NEWS });
  if (!port) return;
  listening = true;
  port.onMessage.addListener(() => listener());
  port.onDisconnect.addListener(() => (listening = false));
}
