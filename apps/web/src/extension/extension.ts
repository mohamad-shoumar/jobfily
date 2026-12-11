import {
  EXTENSION_ID,
  ExtensionConnect,
  ExtensionFinished,
  ExtensionHello,
  type ExtensionRequest,
} from '@jobfily/shared';

/** chrome.runtime as a web page sees it: there only when an installed extension lets this site in. */
interface PageRuntime {
  sendMessage?: (extensionId: string, message: ExtensionRequest) => Promise<unknown>;
}

/** A sleeping extension wakes in well under this. */
const HELLO_WITHIN_MS = 2000;
/** The extension asks the api before it answers these. */
const CONNECT_WITHIN_MS = 20_000;

/** The extension's answer; null when it is not installed, is switched off, or says nothing in time. */
async function ask(message: ExtensionRequest, withinMs: number): Promise<unknown> {
  const runtime = (globalThis as { chrome?: { runtime?: PageRuntime } }).chrome?.runtime;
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

/** The Jobfily extension in this browser: its version and whether it is connected; null without one. */
export async function findExtension(): Promise<ExtensionHello | null> {
  return ExtensionHello.safeParse(await ask({ type: 'hello' }, HELLO_WITHIN_MS)).data ?? null;
}

/** Where to send this tab to connect the extension; null when it could not start. */
export async function startConnecting(): Promise<string | null> {
  const answer = await ask({ type: 'connect' }, CONNECT_WITHIN_MS);
  return ExtensionConnect.safeParse(answer).data?.url ?? null;
}

/** Hands the user's answer on the consent page to the extension; "absent" when it does not reply. */
export async function finishConnecting(
  url: string,
): Promise<ExtensionFinished['result'] | 'absent'> {
  const answer = await ask({ type: 'finish_connecting', url }, CONNECT_WITHIN_MS);
  return ExtensionFinished.safeParse(answer).data?.result ?? 'absent';
}
