import type { OwnerStatsResponse } from '@jobfily/shared';
import type { ReactNode } from 'react';
import { NotFound } from '../pages/NotFound';
import { Loading, Problem } from '../ui/states';
import { useLoad } from '../ui/use-load';
import { getOwnerStats } from './api';

const number = new Intl.NumberFormat('en-US');

/** One count under its name: a term and its value, in a grid of them. */
function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="stat">
      <dt>{label}</dt>
      <dd>{number.format(value)}</dd>
    </div>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="card stack" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

const BAR_WIDTH = 10;
const CHART_HEIGHT = 100;

/**
 * One bar a day. Sized by SVG attributes, as the CSP allows no inline style; each bar's title says
 * its day and count on hover, and the list below says the same for everyone.
 */
function DayBars({ days }: { days: OwnerStatsResponse['signUps']['perDay'] }) {
  const most = Math.max(1, ...days.map((d) => d.count));
  const peak = days.reduce((a, b) => (b.count > a.count ? b : a), days[0]!);
  const label =
    peak.count === 0
      ? 'Sign-ups per day, last 30 days: none'
      : `Sign-ups per day, last 30 days: most on ${peak.day}, ${peak.count}`;
  return (
    <svg
      className="day-bars"
      role="img"
      aria-label={label}
      viewBox={`0 0 ${days.length * BAR_WIDTH} ${CHART_HEIGHT}`}
      preserveAspectRatio="none"
    >
      {days.map((d, i) => {
        const height = d.count === 0 ? 0 : Math.max(2, (d.count / most) * CHART_HEIGHT);
        return (
          <rect
            key={d.day}
            x={i * BAR_WIDTH + 1}
            y={CHART_HEIGHT - height}
            width={BAR_WIDTH - 2}
            height={height}
          >
            <title>{`${d.day}: ${d.count}`}</title>
          </rect>
        );
      })}
    </svg>
  );
}

function StatsView({ stats }: { stats: OwnerStatsResponse }) {
  const { signUps, assistantsConnected, autofill, applicationsByStage: stage } = stats;
  return (
    <div className="stack narrow">
      <header className="page-head">
        <h1>Site stats</h1>
        <p className="muted">
          Counts across all of Joblify, as of when this page loaded. Nothing here names anyone. Days
          are UTC days.
        </p>
      </header>

      <Section id="stats-sign-ups" title="Sign-ups">
        <dl className="stat-grid">
          <Stat label="Total" value={signUps.total} />
          <Stat label="Last 7 days" value={signUps.last7Days} />
          <Stat label="Last 30 days" value={signUps.last30Days} />
          <Stat label="Finished the welcome steps" value={stats.welcomeFinished} />
        </dl>
        <h3>Per day, the last 30 days</h3>
        <DayBars days={signUps.perDay} />
        <details>
          <summary>Each day’s count</summary>
          <ol className="plain-list day-list" aria-label="Sign-ups per day">
            {signUps.perDay.map((d) => (
              <li key={d.day}>
                <span className="muted">{d.day}</span>
                <span>{number.format(d.count)}</span>
              </li>
            ))}
          </ol>
        </details>
      </Section>

      <Section id="stats-connections" title="Connections">
        <p className="muted small">Connected now: not disconnected, and still able to sign in.</p>
        <dl className="stat-grid">
          <Stat label="Extensions" value={stats.extensionsConnected} />
          <Stat label="Assistants" value={assistantsConnected.total} />
          {assistantsConnected.byClient.map((c) => (
            <Stat key={c.client} label={c.client} value={c.count} />
          ))}
        </dl>
      </Section>

      <Section id="stats-autofill" title="Autofill">
        <p className="muted small">The last fill of each saved job: one per person and job.</p>
        <dl className="stat-grid">
          <Stat label="Jobs filled" value={autofill.total} />
          <Stat label="Last 7 days" value={autofill.last7Days} />
          <Stat label="Filled" value={autofill.byState.filled} />
          <Stat label="Needs a check" value={autofill.byState.needs_check} />
          <Stat label="Failed" value={autofill.byState.failed} />
          <Stat label="Still filling" value={autofill.byState.filling} />
          <Stat label="Fields filled" value={autofill.fieldsFilled} />
        </dl>
      </Section>

      <Section id="stats-tracker" title="Tracker">
        <dl className="stat-grid">
          <Stat label="Saved" value={stage.saved} />
          <Stat label="Applied" value={stage.applied} />
          <Stat label="Interviewing" value={stage.interviewing} />
          <Stat label="Offer" value={stage.offer} />
          <Stat label="Rejected" value={stage.rejected} />
          <Stat label="Closed" value={stage.closed} />
        </dl>
      </Section>

      <Section id="stats-catalog" title="Catalog">
        <dl className="stat-grid">
          <Stat label="Open jobs" value={stats.openJobs} />
        </dl>
      </Section>
    </div>
  );
}

/**
 * The site's counts, for its owners. The app shows this page to an owner only; if the api answers
 * 404 all the same (the owner list changed), it is the page-not-found page, as for anyone else.
 */
export function Stats() {
  const { data, error, loading, reload } = useLoad(getOwnerStats);
  if (error) return <Problem error={error} onRetry={reload} />;
  if (loading || data === undefined) return <Loading>Loading the site stats…</Loading>;
  if (data === null) return <NotFound />;
  return <StatsView stats={data} />;
}
