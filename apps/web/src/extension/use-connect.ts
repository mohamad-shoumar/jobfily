import { useState } from 'react';
import { startConnecting } from './extension';

/** Connect the extension: this tab goes to the consent page, or `failed` says it could not start. */
export function useConnect() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function connect() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const url = await startConnecting();
    if (url !== null) return window.location.assign(url);
    setFailed(true);
    setBusy(false);
  }
  return { connect: () => void connect(), busy, failed };
}

export const CONNECT_FAILED = 'The extension could not start connecting. Try again.';
