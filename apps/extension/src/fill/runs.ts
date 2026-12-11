import { NO_NOTE, Note, Run } from './run';

/** The part of chrome.storage.session used here. */
export interface SessionStore {
  get(key: string | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string[]): Promise<void>;
}

const RUN = 'run:';
const NOTE = 'note:';
export const runKey = (jobId: string) => RUN + jobId;
export const noteKey = (runId: string) => NOTE + runId;

/** Waits for its turn: one at a time under each name, in the worker and the options page together. */
export const alone = async <T>(name: string, run: () => Promise<T>): Promise<T> =>
  navigator.locks.request(`jobfily-${name}`, run);

/** The runs of this browser session, one per job. Every change is made alone: events overlap. */
export class Runs {
  constructor(private readonly store: SessionStore) {}

  async all(): Promise<Run[]> {
    const kept = await this.store.get(null);
    return Object.entries(kept)
      .filter(([key]) => key.startsWith(RUN))
      .flatMap(([, value]) => Run.safeParse(value).data ?? []);
  }

  async byId(id: string): Promise<Run | null> {
    return (await this.all()).find((run) => run.id === id) ?? null;
  }

  async byTab(tabId: number): Promise<Run | null> {
    return (await this.all()).find((run) => run.tabId === tabId) ?? null;
  }

  /** Replaces a job's run by what `change` makes of it. */
  put(jobId: string, change: (run: Run | null) => Run): Promise<Run> {
    return alone('runs', async () => {
      const key = runKey(jobId);
      const run = change(Run.safeParse((await this.store.get(key))[key]).data ?? null);
      await this.store.set({ [key]: run });
      return run;
    });
  }

  /** Changes one run; null when it is gone, or when the job was started again since. */
  change(id: string, change: (run: Run) => Run): Promise<Run | null> {
    return alone('runs', async () => {
      const run = await this.byId(id);
      if (!run) return null;
      const changed = change(run);
      if (changed !== run) await this.store.set({ [runKey(run.jobId)]: changed });
      return changed;
    });
  }

  /** Forgets a run and its note. */
  async forget(run: Run): Promise<void> {
    await alone('runs', async () => {
      const stillThere = await this.byId(run.id);
      await this.store.remove([noteKey(run.id), ...(stillThere ? [runKey(run.jobId)] : [])]);
    });
  }

  async note(runId: string): Promise<Note> {
    const key = noteKey(runId);
    return Note.safeParse((await this.store.get(key))[key]).data ?? NO_NOTE;
  }

  async keepNote(runId: string, note: Note): Promise<void> {
    await this.store.set({ [noteKey(runId)]: note });
  }
}
