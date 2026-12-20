import { type ExpressionBuilder, sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type { DB } from '../../../database/schema.js';
import { acrossAllUsers } from '../../../database/user-scope.js';
import type { SiteCountsReader } from '../application/ports/site-counts.js';
import { countWindows, type SiteCounts } from '../domain/site-stats.js';

/** The Jobfily extension's one scope: its connections are counted apart from the assistants'. */
const EXTENSION_SCOPE = 'autofill';

type Grants = ExpressionBuilder<DB & { g: DB['mcp_grants'] }, 'g'>;

/**
 * The whole site's counts, for its owner. Every query counts or groups across all users and
 * returns numbers, plus the stage, state, day or client name it groups by; never a user's id,
 * email or row. So it runs on `acrossAllUsers`, data rule 7's exception for these counts. One
 * repeatable-read transaction, so the counts are of one moment.
 */
export class KyselySiteCounts implements SiteCountsReader {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = acrossAllUsers(db);
  }

  async read(now: Date): Promise<SiteCounts> {
    const { weekAgo, monthAgo, firstDay } = countWindows(now);
    // A connection is live while one of its tokens can still be used, as the account page counts it.
    const live = (eb: Grants) =>
      eb.exists(
        eb
          .selectFrom('mcp_tokens as t')
          .select('t.grant_id')
          .whereRef('t.grant_id', '=', 'g.id')
          .where('t.expires_at', '>', now)
          .where('t.used_at', 'is', null),
      );
    const extension = sql<boolean>`${EXTENSION_SCOPE} = any(g.scopes)`;
    const day = sql<string>`to_char(created_at at time zone 'UTC', 'YYYY-MM-DD')`;

    return this.db
      .transaction()
      .setIsolationLevel('repeatable read')
      .execute(async (trx) => {
        const users = await trx
          .selectFrom('users')
          .select((eb) => [
            eb.fn.countAll<string>().as('total'),
            eb.fn.countAll<string>().filterWhere('created_at', '>', weekAgo).as('week'),
            eb.fn.countAll<string>().filterWhere('created_at', '>', monthAgo).as('month'),
          ])
          .executeTakeFirstOrThrow();
        const byDay = await trx
          .selectFrom('users')
          .select((eb) => [day.as('day'), eb.fn.countAll<string>().as('count')])
          .where('created_at', '>=', firstDay)
          .groupBy(day)
          .execute();
        const welcome = await trx
          .selectFrom('profiles')
          .select((eb) => eb.fn.countAll<string>().as('count'))
          .where('onboarded_at', 'is not', null)
          .executeTakeFirstOrThrow();
        const extensions = await trx
          .selectFrom('mcp_grants as g')
          .select((eb) => eb.fn.countAll<string>().as('count'))
          .where('g.revoked_at', 'is', null)
          .where(live)
          .where(extension)
          .executeTakeFirstOrThrow();
        const assistants = await trx
          .selectFrom('mcp_grants as g')
          .innerJoin('mcp_clients as c', 'c.id', 'g.client_id')
          .select((eb) => ['c.name', eb.fn.countAll<string>().as('count')])
          .where('g.revoked_at', 'is', null)
          .where(live)
          .where((eb) => eb.not(extension))
          .groupBy('c.name')
          .execute();
        const runs = await trx
          .selectFrom('autofill_runs')
          .select((eb) => [
            eb.fn.countAll<string>().as('total'),
            eb.fn.countAll<string>().filterWhere('started_at', '>', weekAgo).as('week'),
            eb.fn.coalesce(eb.fn.sum<string>('filled'), sql<string>`0`).as('filled'),
          ])
          .executeTakeFirstOrThrow();
        const states = await trx
          .selectFrom('autofill_runs')
          .select((eb) => ['state', eb.fn.countAll<string>().as('count')])
          .groupBy('state')
          .execute();
        const stages = await trx
          .selectFrom('applications')
          .select((eb) => ['stage', eb.fn.countAll<string>().as('count')])
          .groupBy('stage')
          .execute();
        const jobs = await trx
          .selectFrom('jobs')
          .select((eb) => eb.fn.countAll<string>().as('count'))
          .where('status', '=', 'open')
          .executeTakeFirstOrThrow();

        return {
          signUps: {
            total: Number(users.total),
            last7Days: Number(users.week),
            last30Days: Number(users.month),
            byDay: byDay.map((d) => ({ day: d.day, count: Number(d.count) })),
          },
          welcomeFinished: Number(welcome.count),
          extensions: Number(extensions.count),
          assistants: assistants.map((a) => ({ name: a.name, count: Number(a.count) })),
          autofill: {
            total: Number(runs.total),
            last7Days: Number(runs.week),
            byState: states.map((s) => ({ state: s.state, count: Number(s.count) })),
            fieldsFilled: Number(runs.filled),
          },
          applications: stages.map((s) => ({ stage: s.stage, count: Number(s.count) })),
          openJobs: Number(jobs.count),
        };
      });
  }
}
