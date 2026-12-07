import { Link } from '../navigation';
import { PATHS } from '../routes';

/**
 * Beside the list on wide screens, below it on small ones: the jobs you hid and how to use Jobfily
 * from your own assistant; signed out, why to sign in.
 */
export function Rail({ signedIn }: { signedIn: boolean }) {
  return (
    <aside aria-label="More" className="rail">
      {signedIn ? (
        <section className="rail-section" aria-labelledby="rail-hidden">
          <h2 id="rail-hidden" className="label">
            Hidden
          </h2>
          <p>Jobs you marked &ldquo;not for me&rdquo; stay off this list.</p>
          <p>
            <Link to={PATHS.hidden}>Jobs you hid</Link>
          </p>
        </section>
      ) : (
        <section className="rail-card" aria-labelledby="rail-sign-in">
          <h2 id="rail-sign-in">Keep your search</h2>
          <p>Sign in to save these filters and hide the jobs that are not for you.</p>
          <p>
            <Link to={PATHS.sign_in} className="button primary">
              Sign in
            </Link>
          </p>
        </section>
      )}
      <section className="rail-card" aria-labelledby="rail-assistant">
        <h2 id="rail-assistant">Ask your own assistant</h2>
        <p>
          Add Jobfily to Claude or ChatGPT and ask about your shortlist in your own chat. No API
          keys.
        </p>
        <p>
          <Link to={signedIn ? PATHS.account : PATHS.home}>How to add it</Link>
        </p>
      </section>
    </aside>
  );
}
