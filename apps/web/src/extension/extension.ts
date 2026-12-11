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

/** The extension's answer; null when it is not installed, is switched off, or says nothing in time. */
async function ask(message: ExtensionRequest, withinMs: number): Promise<unknown> {
  const runtime = pageRuntime();
  if (!runtime?.sendMessage) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), withinMs);
  });
  try {
    // Rejects at once when another extension lets this site in but ours is not there.
    return await Promise.race([runtime.sendMessage(EXTENSION_ID, message), late]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The Jobfily extension in this browser; null without one. */
export async function findExtension(): Promise<ExtensionHello | null> {
  return ExtensionHello.safeParse(await ask({ type: 'hello' }, HELLO_WITHIN_MS)).data ?? null;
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
 * some idle time): asked for again at each fill. Only the last one who asked is told.
 */
export function onExtensionNews(heard: () => void): void {
  listener = heard;
  if (listening) return;
  const port = pageRuntime()?.connect?.(EXTENSION_ID, { name: EXTENSION_NEWS });
  if (!port) return;
  listening = true;
  port.onMessage.addListener(() => listener());
  port.onDisconnect.addListener(() => (listening = false));
}
