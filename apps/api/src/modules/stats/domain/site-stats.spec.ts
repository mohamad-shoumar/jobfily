import { describe, expect, it } from 'vitest';
import { clientLabel, countWindows, siteStats, type SiteCounts } from './site-stats.js';

const NOW = new Date('2026-12-20T00:30:00Z');

const none: SiteCounts = {
  signUps: { total: 0, last7Days: 0, last30Days: 0, byDay: [] },
  welcomeFinished: 0,
  extensions: 0,
  assistants: [],
  autofill: { total: 0, last7Days: 0, byState: [], fieldsFilled: 0 },
  applications: [],
  openJobs: 0,
};

describe('the site stats the owner sees: counts only', () => {
  it('the windows are the last 7 and 30 days to the minute, and the 30 UTC days ending today', () => {
    expect(countWindows(NOW)).toEqual({
      weekAgo: new Date('2026-12-13T00:30:00Z'),
      monthAgo: new Date('2026-11-20T00:30:00Z'),
      firstDay: new Date('2026-11-21T00:00:00Z'),
    });
  });

  it('sign-ups per day: the 30 UTC days ending today, oldest first, a day with none at 0', () => {
    const stats = siteStats(
      {
        ...none,
        signUps: {
          total: 9,
          last7Days: 3,
          last30Days: 5,
          byDay: [
            { day: '2026-12-20', count: 2 },
            { day: '2026-11-21', count: 1 },
          ],
        },
      },
      NOW,
    );
    const days = stats.signUps.perDay;
    expect(days).toHaveLength(30);
    expect(days[0]).toEqual({ day: '2026-11-21', count: 1 });
    expect(days[29]).toEqual({ day: '2026-12-20', count: 2 });
    expect(days.slice(1, 29).every((d) => d.count === 0)).toBe(true);
    expect(new Set(days.map((d) => d.day)).size).toBe(30);
    expect(stats.signUps).toMatchObject({ total: 9, last7Days: 3, last30Days: 5 });
  });

  it('a day outside the 30 is never shown, even if the counts hold one', () => {
    const stats = siteStats(
      { ...none, signUps: { ...none.signUps, byDay: [{ day: '2026-11-20', count: 4 }] } },
      NOW,
    );
    expect(stats.signUps.perDay.map((d) => d.count).reduce((a, b) => a + b)).toBe(0);
  });

  it('every tracker stage and every Autofill state is listed, at 0 when there is none', () => {
    const stats = siteStats(
      {
        ...none,
        applications: [{ stage: 'applied', count: 4 }],
        autofill: {
          total: 3,
          last7Days: 1,
          byState: [{ state: 'filled', count: 3 }],
          fieldsFilled: 41,
        },
      },
      NOW,
    );
    expect(stats.applicationsByStage).toEqual({
      saved: 0,
      applied: 4,
      interviewing: 0,
      offer: 0,
      rejected: 0,
      closed: 0,
    });
    expect(stats.autofill).toEqual({
      total: 3,
      last7Days: 1,
      byState: { filled: 3, needs_check: 0, failed: 0, filling: 0 },
      fieldsFilled: 41,
    });
  });

  it('assistants are grouped as Claude, ChatGPT or Other, and their total is the sum', () => {
    const stats = siteStats(
      {
        ...none,
        assistants: [
          { name: 'Claude', count: 3 },
          { name: 'claude.ai', count: 1 },
          { name: 'ChatGPT', count: 2 },
          { name: null, count: 1 },
          { name: 'Something <b>else</b>', count: 1 },
        ],
      },
      NOW,
    );
    expect(stats.assistantsConnected).toEqual({
      total: 8,
      byClient: [
        { client: 'Claude', count: 4 },
        { client: 'ChatGPT', count: 2 },
        { client: 'Other', count: 2 },
      ],
    });
  });

  it('a client’s own name is never shown: any name that is not Claude or ChatGPT is Other', () => {
    expect(clientLabel('Claude')).toBe('Claude');
    expect(clientLabel('Claude Code')).toBe('Claude');
    expect(clientLabel('ChatGPT')).toBe('ChatGPT');
    expect(clientLabel('OpenAI ChatGPT connector')).toBe('ChatGPT');
    expect(clientLabel('Notclaude')).toBe('Other');
    expect(clientLabel('Sam Example’s tool')).toBe('Other');
    expect(clientLabel(null)).toBe('Other');
  });
});
