import { RUN_STATES, type RunState } from '../../autofill/domain/vocabulary.js';
import { STAGES, type Stage } from '../../tracker/domain/vocabulary.js';

/** How many UTC days the sign-ups are listed for, ending today. */
export const DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The rows counted, as the database groups them. Counts only: no row names a person. */
export interface SiteCounts {
  signUps: {
    total: number;
    last7Days: number;
    last30Days: number;
    /** Sign-ups by UTC day ('YYYY-MM-DD') since `firstDay`; days with none are left out. */
    byDay: { day: string; count: number }[];
  };
  welcomeFinished: number;
  extensions: number;
  /** Live assistant connections by their client's name (any text a client gave, or none). */
  assistants: { name: string | null; count: number }[];
  autofill: {
    total: number;
    last7Days: number;
    byState: { state: string; count: number }[];
    fieldsFilled: number;
  };
  applications: { stage: string; count: number }[];
  openJobs: number;
}

export type AssistantClient = 'Claude' | 'ChatGPT' | 'Other';

export interface SiteStats {
  signUps: {
    total: number;
    last7Days: number;
    last30Days: number;
    perDay: { day: string; count: number }[];
  };
  welcomeFinished: number;
  extensionsConnected: number;
  assistantsConnected: { total: number; byClient: { client: AssistantClient; count: number }[] };
  autofill: {
    total: number;
    last7Days: number;
    byState: Record<RunState, number>;
    fieldsFilled: number;
  };
  applicationsByStage: Record<Stage, number>;
  openJobs: number;
}

/** The windows counted at `now`: 7 and 30 days back to the minute, and the first of the 30 UTC days. */
export function countWindows(now: Date): { weekAgo: Date; monthAgo: Date; firstDay: Date } {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return {
    weekAgo: new Date(now.getTime() - 7 * DAY_MS),
    monthAgo: new Date(now.getTime() - 30 * DAY_MS),
    firstDay: new Date(today - (DAYS - 1) * DAY_MS),
  };
}

/**
 * Which assistant a connection is. A client names itself (any text, up to 100 characters), so its
 * name is never shown: only Claude, ChatGPT, or Other.
 */
export function clientLabel(name: string | null): AssistantClient {
  const words = (name ?? '').toLowerCase().split(/[^a-z0-9]+/);
  if (words.includes('claude')) return 'Claude';
  if (words.includes('chatgpt')) return 'ChatGPT';
  return 'Other';
}

const countOf = <K extends string>(keys: readonly K[], rows: { key: string; count: number }[]) =>
  Object.fromEntries(
    keys.map((key) => [key, rows.filter((r) => r.key === key).reduce((n, r) => n + r.count, 0)]),
  ) as Record<K, number>;

/** The counts as the owner sees them: every day, stage, state and client listed, 0 when none. */
export function siteStats(counts: SiteCounts, now: Date): SiteStats {
  const { firstDay } = countWindows(now);
  const byDay = new Map(counts.signUps.byDay.map((d) => [d.day, d.count]));
  const perDay = Array.from({ length: DAYS }, (_, i) => {
    const day = new Date(firstDay.getTime() + i * DAY_MS).toISOString().slice(0, 10);
    return { day, count: byDay.get(day) ?? 0 };
  });
  const clients: AssistantClient[] = ['Claude', 'ChatGPT', 'Other'];
  const byClient = countOf(
    clients,
    counts.assistants.map((a) => ({ key: clientLabel(a.name), count: a.count })),
  );
  return {
    signUps: {
      total: counts.signUps.total,
      last7Days: counts.signUps.last7Days,
      last30Days: counts.signUps.last30Days,
      perDay,
    },
    welcomeFinished: counts.welcomeFinished,
    extensionsConnected: counts.extensions,
    assistantsConnected: {
      total: clients.reduce((n, c) => n + byClient[c], 0),
      byClient: clients.map((client) => ({ client, count: byClient[client] })),
    },
    autofill: {
      total: counts.autofill.total,
      last7Days: counts.autofill.last7Days,
      byState: countOf(
        RUN_STATES,
        counts.autofill.byState.map((s) => ({ key: s.state, count: s.count })),
      ),
      fieldsFilled: counts.autofill.fieldsFilled,
    },
    applicationsByStage: countOf(
      STAGES,
      counts.applications.map((a) => ({ key: a.stage, count: a.count })),
    ),
    openJobs: counts.openJobs,
  };
}
