/** The app's pages. The web server sends every path that is not a file to index.html. */
export type Route =
  | 'home'
  | 'shortlist'
  | 'tracker'
  | 'hidden'
  | 'account'
  | 'profile'
  | 'welcome'
  | 'privacy'
  | 'sign_in'
  | 'email_landing'
  | 'consent'
  | 'stats'
  | 'not_found';

/** Each page's path. The email link's page is EMAIL_LINK_PATH in the api; the consent page's, ADR 014. */
export const PATHS = {
  home: '/',
  shortlist: '/shortlist',
  tracker: '/tracker',
  hidden: '/hidden',
  account: '/account',
  profile: '/profile',
  welcome: '/welcome',
  privacy: '/privacy',
  sign_in: '/sign-in',
  email_landing: '/sign-in/email',
  consent: '/oauth/consent',
  stats: '/stats',
} as const satisfies Record<Exclude<Route, 'not_found'>, string>;

const BY_PATH = new Map<string, Route>(
  Object.entries(PATHS).map(([route, path]) => [path, route as Route]),
);

/** The page a path shows: exact match (a trailing slash allowed), else not found. */
export function routeFor(pathname: string): Route {
  const path = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname;
  return BY_PATH.get(path) ?? 'not_found';
}

/** Pages that need a session: signed out, they send you to sign in and bring you back. */
export const SIGNED_IN_ONLY: ReadonlySet<Route> = new Set<Route>([
  'tracker',
  'hidden',
  'account',
  'profile',
  'welcome',
]);

const TITLES: Record<Route, string | null> = {
  home: null,
  shortlist: 'Shortlist',
  tracker: 'Tracker',
  hidden: 'Jobs you hid',
  account: 'Account',
  profile: 'Your profile',
  welcome: 'Welcome',
  privacy: 'Privacy',
  sign_in: 'Sign in',
  email_landing: 'Signing in',
  consent: 'Connect an assistant',
  stats: 'Site stats',
  not_found: 'Page not found',
};

/** The browser tab's title: the page, then the app's name. */
export function titleFor(route: Route): string {
  const title = TITLES[route];
  return title === null ? 'Jobfily' : `${title} · Jobfily`;
}

/**
 * The path an older address's fragment meant: the shortlist and the health check lived at "#/shortlist"
 * and "#/". Any other fragment (an email link's "#token=...") is not an old address.
 */
export function legacyPath(hash: string): string | null {
  if (hash === '#/shortlist') return PATHS.shortlist;
  if (hash === '#/') return PATHS.home;
  return null;
}
