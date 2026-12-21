import { Link } from '../navigation';
import { PATHS } from '../routes';
import type { Me } from '../session';

/**
 * The app's name, the pages as big words (the tracker once signed in), and Account or Sign in.
 */
export function Header({ me }: { me: Me }) {
  const signedIn = typeof me === 'object' && me !== null;
  return (
    <header className={signedIn ? 'site-header signed-in' : 'site-header'}>
      <div className="brand-row">
        <Link to={PATHS.home} className="brand">
          Joblify
        </Link>
        <nav aria-label="Main">
          <ul className="tabs">
            <li>
              <Link to={PATHS.shortlist} className="tab">
                Shortlist
              </Link>
            </li>
            {signedIn && (
              <li>
                <Link to={PATHS.tracker} className="tab">
                  Tracker
                </Link>
              </li>
            )}
          </ul>
        </nav>
      </div>
      {signedIn ? (
        <Link to={PATHS.account} className="button">
          Account
        </Link>
      ) : me === null ? (
        <Link to={PATHS.sign_in} className="button">
          Sign in
        </Link>
      ) : null}
    </header>
  );
}
