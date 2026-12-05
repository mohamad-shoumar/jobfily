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

/** The current path, kept up to date. */
export function usePath(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname);
}

/** Goes to a page of this app; `replace` leaves no history entry (for redirects). */
export function navigate(to: string, { replace = false } = {}): void {
  if (replace) window.history.replaceState(null, '', to);
  else window.history.pushState(null, '', to);
  window.scrollTo(0, 0);
  window.dispatchEvent(new Event(CHANGE));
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
    navigate(to);
  }
  const current = window.location.pathname === to ? 'page' : undefined;
  return <a href={to} aria-current={current} {...props} onClick={onClick} />;
}

/** Sets the browser tab's title for a page. */
export function usePageTitle(route: Route): void {
  useEffect(() => {
    document.title = titleFor(route);
  }, [route]);
}
