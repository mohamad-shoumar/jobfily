import { describe, expect, it } from 'vitest';
import { ConfigError } from '../../../config/config.js';
import { loadPlatformConfig } from './platform.config.js';

describe('loadPlatformConfig', () => {
  it('by default the worker polls every 30 s, maintenance runs every 60 s and POST /queue/ping is off', () => {
    expect(loadPlatformConfig({})).toEqual({
      pingRoute: false,
      queue: { pollingSeconds: 30, superviseSeconds: 60 },
    });
  });

  it('reads a low polling and maintenance interval, so tests do not wait 30 s for a pickup', () => {
    const config = loadPlatformConfig({ QUEUE_POLLING_SECONDS: '1', QUEUE_SUPERVISE_SECONDS: '1' });
    expect(config.queue).toEqual({ pollingSeconds: 1, superviseSeconds: 1 });
  });

  it('mounts POST /queue/ping only when PING_ROUTE is on', () => {
    expect(loadPlatformConfig({ PING_ROUTE: 'on' }).pingRoute).toBe(true);
    expect(loadPlatformConfig({ PING_ROUTE: 'off' }).pingRoute).toBe(false);
  });

  it('refuses a polling interval pg-boss would refuse (under 0.5 s) or one too long to pick up a job in time (over 300 s)', () => {
    expect(() => loadPlatformConfig({ QUEUE_POLLING_SECONDS: '0.1' })).toThrow(
      /QUEUE_POLLING_SECONDS/,
    );
    expect(() => loadPlatformConfig({ QUEUE_POLLING_SECONDS: '301' })).toThrow(
      /QUEUE_POLLING_SECONDS/,
    );
  });

  it('names every bad variable and never echoes a value', () => {
    expect.assertions(3);
    try {
      loadPlatformConfig({
        QUEUE_POLLING_SECONDS: 'hunter2',
        QUEUE_SUPERVISE_SECONDS: '0',
        PING_ROUTE: 'yes-hunter2',
      });
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).variables).toEqual([
        'PING_ROUTE',
        'QUEUE_POLLING_SECONDS',
        'QUEUE_SUPERVISE_SECONDS',
      ]);
      expect((error as Error).message).not.toContain('hunter2');
    }
  });
});
