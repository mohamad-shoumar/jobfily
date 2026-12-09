import type { ReactNode } from 'react';
import { Link } from '../navigation';
import { PATHS } from '../routes';

/**
 * Beside the list on wide screens: the filters, and, signed out, why to sign in. On small screens
 * the filters open from the Filters button instead, so only the sign-in card shows, below the list.
 */
export function Rail({ signedIn, filters }: { signedIn: boolean; filters?: ReactNode }) {
  if (signedIn && !filters) return null;
  return (
    <aside aria-label="Beside the list" className={signedIn ? 'rail wide-only' : 'rail'}>
      {filters && (
        <section aria-labelledby="rail-filters" className="rail-filters wide-only">
          <h2 id="rail-filters">Filters</h2>
          {filters}
        </section>
      )}
      {!signedIn && (
        <section className="rail-card" aria-labelledby="rail-sign-in">
          <h2 id="rail-sign-in">Keep your search</h2>
          <p>Sign in to save these filters and set aside the jobs that are not for you.</p>
          <p>
            <Link to={PATHS.sign_in} className="button primary">
              Sign in
            </Link>
          </p>
        </section>
      )}
    </aside>
  );
}
