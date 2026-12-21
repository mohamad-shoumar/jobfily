import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fixedClock } from '../../../shared/clock.js';
import { createTestDatabase, type TestDatabase } from '../../../testing/test-database.js';
import { storeTuneJobs } from '../../../testing/tune-catalog.js';
import { GetSiteStats } from '../application/get-site-stats.js';
import { KyselySiteCounts } from './kysely-site-counts.js';

// The owner's site counts over made-up rows in real Postgres, at a fixed time, with rows just inside
// and just outside each window.
const NOW = new Date('2026-06-15T12:00:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const CALDER = 'ashby:calder:def536e4-8ac4-42c9-be4a-a415af316119';
const MASTERBORN = 'lever:masterborn-2:449dab93-d089-4094-ab7e-1cea3e2ad4d1';
const SUPABASE = 'ashby:supabase:f6035bf8-4f44-4425-9944-d5509a3c8652';

describe('the site counts in Postgres: every user, counts only', { timeout: 120_000 }, () => {
  let t: TestDatabase;

  const user = async (name: string, createdAt: Date) =>
    (
      await t.db
        .insertInto('users')
        .values({ email: `${name}@example.com`, created_at: createdAt })
        .returning('id')
        .executeTakeFirstOrThrow()
    ).id;

  const client = async (name: string | null, kind: 'registered' | 'metadata_document') => {
    const id =
      kind === 'registered'
        ? `jfm_${randomBytes(16).toString('base64url').slice(0, 22)}`
        : `https://${randomBytes(4).toString('hex')}.example/client.json`;
    await t.db
      .insertInto('mcp_clients')
      .values({
        id,
        kind,
        name,
        uri: null,
        redirect_uris: ['https://assistant.example/callback'],
        created_at: ago(40 * DAY),
        refresh_after: kind === 'metadata_document' ? NOW : null,
      })
      .execute();
    return id;
  };

  /** A connection; `tokens` says which of its tokens are still usable at NOW. */
  const grant = async (
    userId: string,
    clientId: string,
    options: { extension?: boolean; revoked?: boolean; tokens: 'access' | 'refresh' | 'none' },
  ) => {
    const { id } = await t.db
      .insertInto('mcp_grants')
      .values({
        user_id: userId,
        client_id: clientId,
        scopes: options.extension ? ['autofill'] : ['shortlist:read'],
        resource: `https://jobfily.example/api/${options.extension ? 'autofill' : 'mcp'}`,
        created_at: ago(2 * DAY),
        revoked_at: options.revoked ? ago(DAY) : null,
        revoked_reason: options.revoked ? 'user' : null,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    const token = (kind: 'access' | 'refresh', createdAt: Date, life: number, used = false) =>
      t.db
        .insertInto('mcp_tokens')
        .values({
          token_hash: randomBytes(32),
          grant_id: id,
          kind,
          created_at: createdAt,
          expires_at: new Date(createdAt.getTime() + life),
          used_at: used ? new Date(createdAt.getTime() + MINUTE) : null,
        })
        .execute();
    // An expired access token and a used refresh token: neither can be used.
    await token('access', ago(2 * DAY), HOUR);
    await token('refresh', ago(2 * DAY), 30 * DAY, true);
    if (options.tokens === 'access') await token('access', ago(30 * MINUTE), HOUR);
    if (options.tokens === 'refresh') await token('refresh', ago(DAY), 30 * DAY);
  };

  const card = (
    userId: string,
    jobId: string,
    stage: 'saved' | 'applied' | 'interviewing' | 'closed',
  ) =>
    t.db
      .insertInto('applications')
      .values({
        user_id: userId,
        job_id: jobId,
        stage,
        closed_reason: stage === 'closed' ? 'not_interested' : null,
        saved_at: ago(20 * DAY),
        applied_at: stage === 'applied' || stage === 'interviewing' ? ago(10 * DAY) : null,
        applied_how: stage === 'applied' || stage === 'interviewing' ? 'by_hand' : null,
        stage_changed_at: ago(10 * DAY),
      })
      .execute();

  const run = (
    userId: string,
    jobId: string,
    state: 'filling' | 'needs_check' | 'filled' | 'failed',
    filled: number,
    startedAt: Date,
  ) =>
    t.db
      .insertInto('autofill_runs')
      .values({
        user_id: userId,
        job_id: jobId,
        state,
        failure: state === 'failed' ? 'no_form' : null,
        filled,
        total: filled + 2,
        started_at: startedAt,
        updated_at: startedAt,
      })
      .execute();

  beforeAll(async () => {
    t = await createTestDatabase();
    const today = await user('sam', ago(HOUR));
    const sixDays = await user('alex', ago(6 * DAY + 23 * HOUR)); // 2026-06-08 13:00
    const overAWeek = await user('robin', ago(7 * DAY + MINUTE)); // 2026-06-08 11:59
    const lateUtc = await user('kim', new Date('2026-06-14T23:30:00Z'));
    const firstDay = await user('jo', ago(29 * DAY)); // 2026-05-17 12:00, the first of the 30 days
    const overAMonth = await user('lee', ago(30 * DAY + MINUTE));
    const lastYear = await user('max', ago(400 * DAY));

    const profile = (userId: string, onboarded: boolean) =>
      t.db
        .insertInto('profiles')
        .values({
          user_id: userId,
          field: 'software',
          onboarded_at: onboarded ? ago(HOUR) : null,
          created_at: ago(2 * HOUR),
          updated_at: ago(HOUR),
        })
        .execute();
    await profile(today, true);
    await profile(overAWeek, true);
    await profile(sixDays, false);

    const claude = await client('Claude', 'metadata_document');
    const chatgpt = await client('ChatGPT', 'registered');
    const unnamed = await client(null, 'registered');
    const extension = await client('Jobfily extension', 'registered');
    await grant(today, claude, { tokens: 'access' });
    await grant(sixDays, claude, { tokens: 'refresh' });
    await grant(overAWeek, claude, { tokens: 'access', revoked: true });
    await grant(lastYear, claude, { tokens: 'none' });
    await grant(firstDay, chatgpt, { tokens: 'access' });
    await grant(overAMonth, unnamed, { tokens: 'refresh' });
    await grant(today, extension, { extension: true, tokens: 'refresh' });
    await grant(sixDays, extension, { extension: true, tokens: 'access', revoked: true });
    await grant(lateUtc, extension, { extension: true, tokens: 'none' });

    const [calder, masterborn, supabase] = (
      await storeTuneJobs(t.db, [
        { id: CALDER, postedAt: ago(DAY), firstSeen: ago(DAY) },
        { id: MASTERBORN, postedAt: ago(DAY), firstSeen: ago(DAY) },
        { id: SUPABASE, postedAt: ago(DAY), firstSeen: ago(DAY), status: 'closed' },
      ])
    ).map((j) => j.jobId) as [string, string, string];

    await card(today, calder, 'saved');
    await card(today, masterborn, 'applied');
    await card(sixDays, calder, 'interviewing');
    await card(overAWeek, supabase, 'closed');
    await run(today, masterborn, 'filled', 10, ago(DAY));
    await run(today, calder, 'needs_check', 5, ago(8 * DAY));
    await run(sixDays, calder, 'failed', 0, ago(2 * DAY));
    await run(overAWeek, supabase, 'filling', 3, ago(3 * HOUR));
  });
  afterAll(async () => {
    await t?.destroy();
  });

  it('counts every user’s rows, each in its window, and nothing about any one person', async () => {
    const stats = await new GetSiteStats(new KyselySiteCounts(t.db), fixedClock(NOW)).execute();
    const perDay = Object.fromEntries(
      stats.signUps.perDay.filter((d) => d.count > 0).map((d) => [d.day, d.count]),
    );
    expect(stats).toEqual({
      signUps: { total: 7, last7Days: 3, last30Days: 5, perDay: stats.signUps.perDay },
      welcomeFinished: 2,
      extensionsConnected: 1,
      assistantsConnected: {
        total: 4,
        byClient: [
          { client: 'Claude', count: 2 },
          { client: 'ChatGPT', count: 1 },
          { client: 'Other', count: 1 },
        ],
      },
      autofill: {
        total: 4,
        last7Days: 3,
        byState: { filled: 1, needs_check: 1, failed: 1, filling: 1 },
        fieldsFilled: 18,
      },
      applicationsByStage: {
        saved: 1,
        applied: 1,
        interviewing: 1,
        offer: 0,
        rejected: 0,
        closed: 1,
      },
      openJobs: 2,
    });
    // Days are UTC days: 23:30 UTC on the 14th is the 14th wherever the database's clock is.
    expect(perDay).toEqual({
      '2026-05-17': 1,
      '2026-06-08': 2,
      '2026-06-14': 1,
      '2026-06-15': 1,
    });
    expect(stats.signUps.perDay[0]!.day).toBe('2026-05-17');
  });

  it('an empty site is all zeros, not an error', async () => {
    const empty = await createTestDatabase();
    try {
      const stats = await new GetSiteStats(
        new KyselySiteCounts(empty.db),
        fixedClock(NOW),
      ).execute();
      expect(stats.signUps).toMatchObject({ total: 0, last7Days: 0, last30Days: 0 });
      expect(stats.autofill).toMatchObject({ total: 0, fieldsFilled: 0 });
      expect(stats.assistantsConnected.total).toBe(0);
      expect(stats.openJobs).toBe(0);
    } finally {
      await empty.destroy();
    }
  });
});
