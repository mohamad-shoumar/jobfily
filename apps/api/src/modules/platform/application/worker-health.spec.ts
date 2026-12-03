import { describe, expect, it } from 'vitest';
import { CheckWorkerHealth, type QueueInstance, type QueueInstances } from './worker-health.js';

const HOST = 'worker-container-1';

const instance = (over: Partial<QueueInstance> = {}): QueueInstance => ({
  name: 'worker',
  host: HOST,
  live: true,
  startedOn: new Date('2026-12-04T10:00:00Z'),
  loops: 4,
  ...over,
});

const registry = (rows: QueueInstance[]): QueueInstances => ({ list: async () => rows });

describe('is the worker on this host healthy (the container health check)', () => {
  it('healthy when its queue instance is live and runs its job loops', async () => {
    const result = await new CheckWorkerHealth(registry([instance()]), HOST).execute();
    expect(result).toEqual({ healthy: true, reason: 'worker live with 4 job loops' });
  });

  it('not healthy when no worker has registered from this host yet', async () => {
    const result = await new CheckWorkerHealth(
      registry([instance({ host: 'another-host' })]),
      HOST,
    ).execute();
    expect(result).toEqual({ healthy: false, reason: 'no worker registered from this host' });
  });

  it('the api, or any other process not named worker, on the same host does not count', async () => {
    const result = await new CheckWorkerHealth(
      registry([instance({ name: 'api' }), instance({ name: null })]),
      HOST,
    ).execute();
    expect(result.healthy).toBe(false);
  });

  it('just started is not healthy: a live instance with no job loops yet is still starting', async () => {
    const result = await new CheckWorkerHealth(registry([instance({ loops: 0 })]), HOST).execute();
    expect(result).toEqual({ healthy: false, reason: 'worker has no job loops yet' });
  });

  it('a worker whose heartbeat stopped is not healthy', async () => {
    const result = await new CheckWorkerHealth(
      registry([instance({ live: false })]),
      HOST,
    ).execute();
    expect(result).toEqual({ healthy: false, reason: 'worker heartbeat stopped' });
  });

  it('only the newest worker on this host counts: a crashed earlier one still reading live does not make a dead one healthy', async () => {
    const crashedEarlier = instance({ startedOn: new Date('2026-12-04T09:00:00Z') });
    const current = instance({ startedOn: new Date('2026-12-04T10:00:00Z'), live: false });
    const result = await new CheckWorkerHealth(registry([crashedEarlier, current]), HOST).execute();
    expect(result.healthy).toBe(false);

    const healthyNow = await new CheckWorkerHealth(
      registry([
        instance({ live: false, startedOn: new Date('2026-12-04T09:00:00Z') }),
        instance(),
      ]),
      HOST,
    ).execute();
    expect(healthyNow.healthy).toBe(true);
  });

  it('a registry that cannot be read is not healthy, and the reason names no value', async () => {
    const failing: QueueInstances = {
      list: async () => {
        throw new Error('connect ECONNREFUSED postgres://user:secret@db:5432/app');
      },
    };
    const result = await new CheckWorkerHealth(failing, HOST).execute();
    expect(result).toEqual({ healthy: false, reason: 'queue registry could not be read' });
  });
});
