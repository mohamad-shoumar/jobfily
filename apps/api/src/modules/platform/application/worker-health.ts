/** The name the worker's queue instance registers under (pg-boss's instance registry). */
export const WORKER_INSTANCE_NAME = 'worker';

/** One process's row in the queue's instance registry, as the health check needs it. */
export interface QueueInstance {
  name: string | null;
  host: string;
  /** Not stopped, and its heartbeat is recent: the registry's own judgment. */
  live: boolean;
  startedOn: Date;
  /** How many job loops (one per queue it works on) the process reported at its last heartbeat. */
  loops: number;
}

/** Port: the processes the queue knows about. */
export interface QueueInstances {
  list(): Promise<QueueInstance[]>;
}

export interface WorkerHealth {
  healthy: boolean;
  /** Fixed words, never a value from the environment or an error. */
  reason: string;
}

/**
 * Use case behind the worker container's health check. It runs on the worker's own host (container),
 * so it judges the newest worker registered from that host: started is not enough, its heartbeat
 * must be current and it must be running its job loops.
 */
export class CheckWorkerHealth {
  constructor(
    private readonly instances: QueueInstances,
    private readonly host: string,
  ) {}

  async execute(): Promise<WorkerHealth> {
    let rows: QueueInstance[];
    try {
      rows = await this.instances.list();
    } catch {
      return { healthy: false, reason: 'queue registry could not be read' };
    }
    const newest = rows
      .filter((row) => row.name === WORKER_INSTANCE_NAME && row.host === this.host)
      .sort((a, b) => b.startedOn.getTime() - a.startedOn.getTime())[0];
    if (!newest) return { healthy: false, reason: 'no worker registered from this host' };
    if (!newest.live) return { healthy: false, reason: 'worker heartbeat stopped' };
    if (newest.loops === 0) return { healthy: false, reason: 'worker has no job loops yet' };
    return { healthy: true, reason: `worker live with ${newest.loops} job loops` };
  }
}
