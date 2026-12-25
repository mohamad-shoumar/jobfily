/** The part of chrome.storage.session used here. */
export interface SessionStore {
  get(key: string | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string[]): Promise<void>;
}

export const RUN = 'run:';
export const NOTE = 'note:';
/** A run is kept under its job, a note under its run. */
export const runKey = (jobId: string) => RUN + jobId;
export const noteKey = (runId: string) => NOTE + runId;
