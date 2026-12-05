import { Link } from '../navigation';
import { PATHS } from '../routes';

/** An address the app does not have. */
export function NotFound() {
  return (
    <section className="stack narrow">
      <h1>Page not found</h1>
      <p>There is no page at this address. It may have moved, or the link may have a typo.</p>
      <p>
        <Link to={PATHS.home}>Go to the home page</Link> or{' '}
        <Link to={PATHS.shortlist}>open the shortlist</Link>.
      </p>
    </section>
  );
}
