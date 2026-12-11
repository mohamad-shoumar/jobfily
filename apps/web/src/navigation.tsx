import { type AnchorHTMLAttributes, type MouseEvent, useEffect, useSyncExternalStore } from 'react';
import { titleFor, type Route } from './routes';

/**
 * Moving between the app's pages without reloading: the address bar's path is the page (routes.ts),
 * history.pushState changes it, and the browser's back and forward buttons work.
 */

const CHANGE = 'jobfily:navigate';

function subscribe(onChange: () => void): () => void {
  window.addEventListener('popstate', onChange);
  window.addEventListener(CHANGE, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(CHANGE, onChange);
  };
}

/** The path in the address bar; "/shortlist/" is "/shortlist". */
export const currentPath = (): string => window.location.pathname.replace(/(.)\/$/, '$1');

/** The current path, kept up to date. */
export function usePath(): string {
  return useSyncExternalStore(subscribe, currentPath);
}

/**
 * Goes to a page of this app; `replace` leaves no history entry (for redirects). Nor does going to
 * the address already open, as in a browser.
 */
export function navigate(to: string, { replace = false } = {}): void {
  const here = new URL(to, window.location.href).href === window.location.href;
  if (replace || here) window.history.replaceState(null, '', to);
  else window.history.pushState(null, '', to);
  window.scrollTo(0, 0);
  window.dispatchEvent(new Event(CHANGE));
}

/** How many parts of the page hold changes not saved yet. */
let unsavedParts = 0;

/** Whether leaving the page now would lose something. */
export const hasUnsavedChanges = () => unsavedParts > 0;

/** Whether the page may be left: yes with everything saved, else the user is asked. */
const mayLeave = () =>
  !hasUnsavedChanges() ||
  window.confirm('You have changes that are not saved. Leave this page and lose them?');

/**
 * Asks before the page is left while `unsaved`: by a link of the app, the browser's Back and Forward,
 * or closing the tab. The app's own redirects (navigate) never ask.
 */
export function useLeaveWarning(unsaved: boolean): void {
  useEffect(() => {
    if (!unsaved) return;
    const { pathname, search } = window.location;
    const onClose = (event: BeforeUnloadEvent) => event.preventDefault();
    const onBack = (event: PopStateEvent) => {
      if (window.location.pathname === pathname || mayLeave()) return;
      // The browser has already changed the address: put it back, and tell no one.
      event.stopImmediatePropagation();
      window.history.pushState(null, '', pathname + search);
    };
    unsavedParts += 1;
    window.addEventListener('beforeunload', onClose);
    window.addEventListener('popstate', onBack, { capture: true });
    return () => {
      unsavedParts -= 1;
      window.removeEventListener('beforeunload', onClose);
      window.removeEventListener('popstate', onBack, { capture: true });
    };
  }, [unsaved]);
}

/** A link to a page of this app. A plain click stays in the app; any other opens as usual. */
export function Link({
  to,
  ...props
}: { to: string } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  function onClick(event: MouseEvent<HTMLAnchorElement>) {
    props.onClick?.(event);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    if (mayLeave()) navigate(to);
  }
  const current = currentPath() === to ? 'page' : undefined;
  return <a href={to} aria-current={current} {...props} onClick={onClick} />;
}

/** Sets the browser tab's title for a page. */
export function usePageTitle(route: Route): void {
  useEffect(() => {
    document.title = titleFor(route);
  }, [route]);
}
