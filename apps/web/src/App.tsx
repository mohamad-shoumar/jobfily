import type { MeResponse } from '@jobfily/shared';
import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AutofillProvider } from './autofill/AutofillProvider';
import { unreachable } from './http';
import { Account } from './identity/Account';
import { getMe } from './identity/api';
import { EmailLanding } from './identity/EmailLanding';
import { peekReturnTo, saveReturnTo, takeReturnTo } from './identity/return-to';
import { SignIn } from './identity/SignIn';
import { SourceCodeLink } from './layout/SourceCodeLink';
import { SOURCE_CODE_URL } from './site';
import { Footer } from './layout/Footer';
import { Header } from './layout/Header';
import { getSavedFilters } from './me/api';
import { messageFor } from './messages';
import { currentPath, navigate, usePageTitle, usePath } from './navigation';
import { Consent } from './oauth/Consent';
import { Home } from './pages/Home';
import { NotFound } from './pages/NotFound';
import { Privacy } from './pages/Privacy';
import { Profile } from './profile/Profile';
import { legacyPath, PATHS, routeFor, SIGNED_IN_ONLY } from './routes';
import { type Me, type Notice, type Session, SessionContext } from './session';
import { Hidden } from './shortlist/Hidden';
import { MyShortlist, Shortlist } from './shortlist/Shortlist';
import { Stats } from './stats/Stats';
import { Tracker } from './tracker/Tracker';
import { focusIfLost } from './ui/focus';
import { Loading, Problem } from './ui/states';
import { useLoad } from './ui/use-load';
import { Welcome } from './welcome/Welcome';

/** The page on screen, as the one to come back to after signing in: the welcome with its step. */
function pageToReturnTo(): string {
  const path = currentPath();
  const step = new URLSearchParams(window.location.search).get('step') ?? '';
  return path === PATHS.welcome && /^[a-z]+$/.test(step) ? `${path}?step=${step}` : path;
}

const isUser = (me: Me): me is MeResponse => typeof me === 'object' && me !== null;

/**
 * Who is signed in. The email link's page signs in by itself, so it is not asked there first: a
 * "signed out" answer arriving after the link's sign-in would undo it.
 */
function useMe() {
  const [me, setMe] = useState<Me>(undefined);
  const [attempt, setAttempt] = useState(0);
  const onLanding = useRef(routeFor(window.location.pathname) === 'email_landing');
  useEffect(() => {
    if (onLanding.current && attempt === 0) return;
    let live = true;
    getMe().then(
      (who) => live && setMe(who),
      () => live && setMe('failed'),
    );
    return () => {
      live = false;
    };
  }, [attempt]);
  // Another tab may have signed in as someone else: the session is then theirs, and everything done
  // here would be too. Asked when the window is used again; a failed answer changes nothing.
  const signedIn = isUser(me);
  useEffect(() => {
    if (!signedIn) return;
    const check = () =>
      void getMe().then(
        (who) =>
          setMe((now) => (isUser(now) && isUser(who) && who.email !== now.email ? who : now)),
        () => undefined,
      );
    const shown = () => document.visibilityState === 'visible' && check();
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', shown);
    return () => {
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', shown);
    };
  }, [signedIn]);
  const retry = useCallback(() => {
    setMe(undefined);
    setAttempt((a) => a + 1);
  }, []);
  return [me, setMe, retry] as const;
}

/**
 * The signed-in shortlist; with no filters saved yet (GET /me/filters answers 404), the welcome
 * steps instead. "Could not ask" never reads as "none saved": the welcome would then start over
 * for someone who has filters.
 */
function MyShortlistPage() {
  const { data: saved, error, loading, reload, set } = useLoad(getSavedFilters);
  useEffect(() => {
    if (saved === null) navigate(PATHS.welcome, { replace: true });
  }, [saved]);
  if (error)
    return (
      <div className="state state-error">
        <p role="alert">Could not load your saved filters. {messageFor(error)}</p>
        <button type="button" onClick={reload}>
          Try again
        </button>
      </div>
    );
  if (loading || saved === undefined || saved === null)
    return <Loading>Loading your shortlist…</Loading>;
  return <MyShortlist saved={saved} onSaved={set} />;
}

/**
 * The sign-in page, in two halves: what Jobfily is on the left, signing in on the right (stacked on
 * small screens). It says so when a page is waiting for you to come back to.
 */
function SignInPage() {
  const returning = peekReturnTo(window.localStorage, new Date()) !== null;
  return (
    <div className="auth">
      <div className="auth-hero">
        <p className="auth-badge">free · open source · no password</p>
        <h1 className="auth-line">Open source job search for developers</h1>
        <p className="auth-sub">Fresh jobs from company boards, in one short list.</p>
      </div>
      {returning && (
        <p className="notice">Sign in to continue: you will come back to that page afterwards.</p>
      )}
      <SignIn />
      {SOURCE_CODE_URL !== null && (
        <p className="small center">
          <SourceCodeLink url={SOURCE_CODE_URL} newTab>
            Read the source code
          </SourceCodeLink>
        </p>
      )}
    </div>
  );
}

/**
 * A page that needs a session, once the app knows who is signed in. It starts over for another
 * account, so nothing of the one before is left on it.
 */
function signedInPage(me: Me, retry: () => void, page: (me: MeResponse) => ReactNode): ReactNode {
  if (me === undefined) return <Loading>Loading…</Loading>;
  if (me === 'failed') return <Problem error={unreachable()} onRetry={retry} />;
  if (me === null) return null; // on its way to the sign-in page
  return <Fragment key={me.email}>{page(me)}</Fragment>;
}

/** The header, the page for the address, and the footer. */
export function App() {
  const path = usePath();
  const route = routeFor(path);
  const [me, setMe, retry] = useMe();
  // The site stats are a page that does not exist to anyone but an owner, in the tab's title too.
  usePageTitle(route === 'stats' && !(isUser(me) && me.owner) ? 'not_found' : route);
  const [notice, setNotice] = useState<(Notice & { path: string }) | null>(null);
  // Said once: it is gone when you leave the page it was for.
  if (notice && notice.path !== path) setNotice(null);

  // An older "#/shortlist" or "#/" address opens its page.
  useEffect(() => {
    const older = legacyPath(window.location.hash);
    if (older) navigate(older, { replace: true });
  }, []);

  // Another page: the keyboard goes to it when the link that opened it went with the page before.
  const main = useRef<HTMLElement>(null);
  const lastPath = useRef(path);
  useEffect(() => {
    if (lastPath.current === path) return;
    lastPath.current = path;
    focusIfLost(main.current);
  }, [path]);

  const signedIn = useCallback((who: MeResponse) => setMe(who), [setMe]);
  const signedOut = useCallback(
    (said?: Notice) => {
      setMe(null);
      setNotice(said ? { ...said, path: PATHS.home } : null);
      navigate(PATHS.home);
    },
    [setMe],
  );
  const ended = useCallback(() => {
    setMe(null);
    saveReturnTo(window.localStorage, pageToReturnTo(), new Date());
    navigate(PATHS.sign_in, { replace: true });
  }, [setMe]);
  const session: Session = useMemo(
    () => ({ me, signedIn, signedOut, ended, retry }),
    [me, signedIn, signedOut, ended, retry],
  );

  // Signed out on a page that needs a session: sign in, then come back. Signed in on the home or
  // sign-in page (Google's sign-in returns to the home page): the page that was waiting, or the
  // shortlist.
  useEffect(() => {
    if (SIGNED_IN_ONLY.has(route) && me === null) {
      saveReturnTo(window.localStorage, pageToReturnTo(), new Date());
      navigate(PATHS.sign_in, { replace: true });
    } else if ((route === 'home' || route === 'sign_in') && isUser(me)) {
      const back = takeReturnTo(window.localStorage, new Date());
      if (back?.startsWith(PATHS.consent)) window.location.assign(back);
      else navigate(back ?? PATHS.shortlist, { replace: true });
    }
  }, [route, path, me]);

  let content: ReactNode;
  // The shortlist and the tracker give AutofillProvider the same place, so it stays as you go from
  // one to the other, and a fill started on the first shows on the second at once.
  switch (route) {
    case 'home':
      content = isUser(me) ? null : <Home />;
      break;
    case 'sign_in':
      content = isUser(me) ? null : <SignInPage />;
      break;
    case 'email_landing':
      content = <EmailLanding />;
      break;
    case 'consent':
      content = <Consent me={me} />;
      break;
    case 'privacy':
      content = <Privacy />;
      break;
    case 'shortlist':
      content =
        me === null ? (
          <Shortlist />
        ) : (
          signedInPage(me, retry, (who) => (
            <AutofillProvider me={who}>
              <MyShortlistPage />
            </AutofillProvider>
          ))
        );
      break;
    case 'tracker':
      content = signedInPage(me, retry, (who) => (
        <AutofillProvider me={who}>
          <Tracker />
        </AutofillProvider>
      ));
      break;
    case 'hidden':
      content = signedInPage(me, retry, () => <Hidden />);
      break;
    case 'account':
      content = signedInPage(me, retry, (who) => <Account me={who} />);
      break;
    case 'profile':
      content = signedInPage(me, retry, () => <Profile />);
      break;
    case 'welcome':
      content = signedInPage(me, retry, (who) => <Welcome me={who} />);
      break;
    case 'stats':
      // Never sends anyone to sign in: signed out, the page does not exist, as for anyone not an owner.
      if (me === undefined) content = <Loading>Loading…</Loading>;
      else if (me === 'failed') content = <Problem error={unreachable()} onRetry={retry} />;
      else content = isUser(me) && me.owner ? <Stats key={me.email} /> : <NotFound />;
      break;
    case 'not_found':
      content = <NotFound />;
      break;
  }

  return (
    <SessionContext.Provider value={session}>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Header me={me} />
      <main ref={main} id="main" tabIndex={-1} className="site-main">
        {notice && (
          <p role="status" aria-label={notice.label} className="notice notice-success">
            {notice.text}
          </p>
        )}
        {content}
      </main>
      <Footer />
    </SessionContext.Provider>
  );
}
