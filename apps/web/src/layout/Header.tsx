import { Link } from '../navigation';
import { PATHS } from '../routes';
import type { Me } from '../session';

/**
 * The app's name, its pages as big words (Shortlist, and Hidden when signed in), and Account or
 * Sign in. The page you are on is in ink, the others muted.
 */
export function Header({ me }: { me: Me }) {
  const signedIn = typeof me === 'object' && me !== null;
  return (
    <header className="site-header">
      <div className="brand-row">
        <Link to={PATHS.home} className="brand">
          Jobfily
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
                <Link to={PATHS.hidden} className="tab">
                  Hidden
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
