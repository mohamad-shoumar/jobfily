import { openConnection } from './chrome';

const element = (id: string) => document.getElementById(id)!;
const status = element('status');
const connect = element('connect');
const disconnect = element('disconnect');
const connection = openConnection();

const UNREACHABLE = 'Could not reach Jobfily. Check your internet connection and try again.';

/** Asks for a token, so a connection Jobfily has ended shows as not connected. */
async function show(): Promise<void> {
  const jobfily = await connection;
  let connected: boolean;
  try {
    connected = (await jobfily.accessToken()) !== null;
    status.textContent = connected
      ? 'Connected to your Jobfily account.'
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
