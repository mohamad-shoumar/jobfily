import { Link } from '../navigation';
import { PATHS } from '../routes';
import { SOURCE_CODE_URL } from '../site';
import { SourceCodeLink } from './SourceCodeLink';

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <span>Jobfily: open-source job search for developers.</span>
        <nav aria-label="Footer" className="footer-nav">
          <Link to={PATHS.privacy}>Privacy</Link>
          <SourceCodeLink url={SOURCE_CODE_URL}>Source code</SourceCodeLink>
        </nav>
      </div>
    </footer>
  );
}
