import { Link } from '../navigation';
import { PATHS } from '../routes';
import type { Me } from '../session';

/** The app's name and its pages: Shortlist, and Hidden and Account signed in, or Sign in. */
export function Header({ me }: { me: Me }) {
  const signedIn = typeof me === 'object' && me !== null;
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link to={PATHS.home} className="brand">
          Jobfily
        </Link>
        <nav aria-label="Main" className="site-nav">
          <Link to={PATHS.shortlist}>Shortlist</Link>
          {signedIn && <Link to={PATHS.hidden}>Hidden</Link>}
          {signedIn ? (
            <Link to={PATHS.account}>Account</Link>
          ) : me === null ? (
            <Link to={PATHS.sign_in}>Sign in</Link>
          ) : null}
        </nav>
      </div>
    </header>
  );
}
