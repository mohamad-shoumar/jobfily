/**
 * The public half of the key the extension's id comes from (EXTENSION_ID in packages/shared), so an
 * unpacked copy has the same id on every computer. The private half was thrown away: it is only
 * needed to sign a .crx file, which Jobfily does not make.
 */
export const PUBLIC_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAspKoGzA3hm0gSkuwJR6lbzlW5aBcArSTlCUPqlfi5CnJDYM2Qd38BOjPVxBynnRZwwLVr+5Hnx6Y6rAIRZKDutvhxKrvOWjvkQiEZciiNRklgMFHqbCUXQhZ2tpeREvCrtRzif8X3vxCuLUIo8DOKbLL8AyBQdabVzbyuBgqEHJoHBQEtAFuCRyuripXNSBQa5i0d9tnBulJO1J7bdNSoBSf2USXH6kfE4giJyzPaCCu27VZ+LcN9tEu4D9xLYIN363eIageJYcrvCbm71bfUH1WE5nwyLSulph4OT5TUEuX/ClPcyHBjcxeGUgKwHIg3EeZOZ1uFPxg5ljGu8W8sQIDAQAB';

const ICONS = { 16: 'icons/16.png', 48: 'icons/48.png', 128: 'icons/128.png' };

/** Every site, asked for on the options page only. */
export const OTHER_SITES = 'https://*/*';

/** The job sites whose application forms the extension fills: every catalog board is on one. */
const JOB_SITES = [
  'https://*.greenhouse.io/*',
  'https://jobs.lever.co/*',
  'https://jobs.eu.lever.co/*',
  'https://jobs.ashbyhq.com/*',
  'https://apply.workable.com/*',
];

export interface BuildSettings {
  /** The Jobfily web app's origin: JOBFILY_ORIGIN. */
  origin: string;
  /** More match patterns the extension may read without asking, for tests: JOBFILY_EXTRA_HOSTS. */
  extraHosts: string[];
  version: string;
}

const LOOPBACK = new Set(['localhost', '127.0.0.1']);

/** The build settings from the environment; throws on an origin that is not https or this computer. */
export function buildSettings(
  env: Record<string, string | undefined>,
  version: string,
): BuildSettings {
  const given = env.JOBFILY_ORIGIN || 'http://localhost:5173';
  const url = URL.canParse(given) ? new URL(given) : null;
  const allowed =
    url !== null &&
    (url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.has(url.hostname)));
  // A "*" would be a wildcard in the manifest's match patterns.
  if (!allowed || url.origin !== given || given.includes('*'))
    throw new Error('JOBFILY_ORIGIN must be an https origin, or http on localhost, with no path');
  const extraHosts = (env.JOBFILY_EXTRA_HOSTS ?? '')
    .split(',')
    .map((host) => host.trim())
    .filter((host) => host !== '');
  return { origin: url.origin, extraHosts, version };
}

/**
 * The Manifest V3 for one Jobfily origin. Only that origin's pages may message the extension.
 * - storage: the connection and the state of a fill.
 * - scripting: put the form filler in an application page the user asked for.
 * - notifications: say when a form is ready.
 * - alarms: end a fill that hangs, also after Chrome stopped the service worker.
 * Not asked for: tabs and webNavigation, which Chrome words as "Read your browsing history". The host
 * permissions already show the addresses of the pages the extension works on.
 */
export function manifest({ origin, extraHosts, version }: BuildSettings) {
  return {
    manifest_version: 3,
    name: 'Jobfily',
    version,
    description: 'Fills job application forms from your Jobfily profile. You press Submit.',
    key: PUBLIC_KEY,
    // Alarms of 30 seconds.
    minimum_chrome_version: '120',
    background: { service_worker: 'background.js' },
    options_ui: { page: 'options.html', open_in_tab: true },
    icons: ICONS,
    action: { default_title: 'Jobfily', default_icon: ICONS },
    permissions: ['storage', 'scripting', 'notifications', 'alarms'],
    host_permissions: [`${origin}/*`, ...JOB_SITES, ...extraHosts],
    optional_host_permissions: [OTHER_SITES],
    externally_connectable: { matches: [`${origin}/*`] },
  } satisfies chrome.runtime.ManifestV3;
}

/** The Jobfily origin a built extension belongs to, read back from its manifest. */
export function originOf(built: { externally_connectable?: { matches?: string[] } }): string {
  const match = built.externally_connectable?.matches?.[0];
  if (!match) throw new Error('the manifest names no Jobfily origin');
  return new URL(match.slice(0, -'/*'.length)).origin;
}
