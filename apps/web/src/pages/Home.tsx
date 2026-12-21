import { SignIn } from '../identity/SignIn';
import { Link } from '../navigation';
import { PATHS } from '../routes';
import { McpSteps } from './McpSteps';

/** The public home page: what Joblify does, sign-in, the public shortlist, and the MCP steps. */
export function Home() {
  return (
    <div className="stack-lg">
      <section className="hero">
        <h1>Developer jobs, with the reasons each one fits</h1>
        <p className="lead">
          Joblify reads the public job boards of thousands of companies every day and tags each
          opening once: role, level, years, place, arrangement and skills, every tag quoting the
          posting. Your shortlist is one search over those tags.
        </p>
        <p>
          <Link to={PATHS.shortlist} className="button primary">
            Browse the public shortlist
          </Link>
        </p>
      </section>

      <div className="home-columns">
        <section aria-labelledby="what-heading" className="stack">
          <h2 id="what-heading">What it does</h2>
          <ul className="features">
            <li>
              <strong>One catalog for everyone.</strong> Greenhouse, Ashby, Lever and Workable
              boards are read daily, and the same opening posted twice is one job.
            </li>
            <li>
              <strong>Tags you can check.</strong> Each tag quotes the posting&rsquo;s own words, or
              says &ldquo;not stated&rdquo;. Missing information never hides a job; only evidence
              against your filters does.
            </li>
            <li>
              <strong>A shortlist with reasons.</strong> Every job shows why it is there. Signed in,
              your filters are saved, and a job you mark &ldquo;not for me&rdquo; does not come
              back.
            </li>
            <li>
              <strong>Inside your own assistant.</strong> Add Joblify to Claude or ChatGPT to search
              your shortlist, keep your tracker, fill in your work history from your CV and draft
              answers for a job&rsquo;s form. You check them and submit.
            </li>
          </ul>
        </section>
        <div className="card">
          <SignIn />
        </div>
      </div>

      <section aria-labelledby="mcp-heading" className="card stack">
        <h2 id="mcp-heading">Add Joblify to Claude or ChatGPT</h2>
        <McpSteps />
      </section>
    </div>
  );
}
