import { describe, expect, it } from 'vitest';
import { ConfigError } from '../../../config/config.js';
import { loadCatalogConfig } from './catalog.config.js';

describe('loadCatalogConfig', () => {
  it('the AI tagger is off unless asked for, so tests, CI and a fresh clone never call a model', () => {
    expect(loadCatalogConfig({})).toEqual({ ai: { tagger: 'off' } });
    expect(loadCatalogConfig({ CATALOG_AI_TAGGER: 'off', CATALOG_AI_DAILY_USD: '5' })).toEqual({
      ai: { tagger: 'off' },
    });
  });

  it('with the Claude CLI on: the daily cap as given, 2 postings at a time and a 120 s call timeout by default', () => {
    expect(
      loadCatalogConfig({ CATALOG_AI_TAGGER: 'claude-cli', CATALOG_AI_DAILY_USD: '1.5' }),
    ).toEqual({
      ai: { tagger: 'claude-cli', dailyUsd: 1.5, concurrency: 2, timeoutMs: 120_000 },
    });
  });

  it('reads the concurrency and the call timeout', () => {
    const { ai } = loadCatalogConfig({
      CATALOG_AI_TAGGER: 'claude-cli',
      CATALOG_AI_DAILY_USD: '0.05',
      CATALOG_AI_CONCURRENCY: '4',
      CATALOG_AI_TIMEOUT_SECONDS: '60',
    });
    expect(ai).toEqual({ tagger: 'claude-cli', dailyUsd: 0.05, concurrency: 4, timeoutMs: 60_000 });
  });

  it('the tagger on with no daily cap is refused: spend is never unbounded', () => {
    expect(() => loadCatalogConfig({ CATALOG_AI_TAGGER: 'claude-cli' })).toThrow(
      /CATALOG_AI_DAILY_USD/,
    );
  });

  it.each([
    ['CATALOG_AI_DAILY_USD', '0'],
    ['CATALOG_AI_DAILY_USD', '-1'],
    ['CATALOG_AI_DAILY_USD', 'lots'],
    ['CATALOG_AI_CONCURRENCY', '0'],
    ['CATALOG_AI_CONCURRENCY', '1.5'],
    ['CATALOG_AI_CONCURRENCY', '17'],
    ['CATALOG_AI_TIMEOUT_SECONDS', '5'],
    // Two calls (title check, then full read) must end inside the queue's 15 minute job limit.
    ['CATALOG_AI_TIMEOUT_SECONDS', '401'],
  ])('refuses %s=%s', (name, value) => {
    expect(() =>
      loadCatalogConfig({
        CATALOG_AI_TAGGER: 'claude-cli',
        CATALOG_AI_DAILY_USD: '1',
        [name]: value,
      }),
    ).toThrow(new RegExp(name));
  });

  it('a tagger that is not off or claude-cli is refused', () => {
    expect(() => loadCatalogConfig({ CATALOG_AI_TAGGER: 'deepseek' })).toThrow(/CATALOG_AI_TAGGER/);
  });

  it('names every bad variable and never echoes a value', () => {
    expect.assertions(3);
    try {
      loadCatalogConfig({
        CATALOG_AI_TAGGER: 'claude-cli',
        CATALOG_AI_DAILY_USD: 'hunter2',
        CATALOG_AI_CONCURRENCY: 'hunter3',
      });
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).variables).toEqual([
        'CATALOG_AI_CONCURRENCY',
        'CATALOG_AI_DAILY_USD',
      ]);
      expect((error as Error).message).not.toMatch(/hunter/);
    }
  });
});
