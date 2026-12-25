/** The user stopped at a field: a change and the leave that follows it come within this. */
export const AUTOSAVE_PAUSE_MS = 300;

/**
 * Saves each field the user leaves, once per edit: leaving it again within the pause starts the pause
 * over. Whether there is anything new to save is for `save` to say.
 */
export class AutoSave {
  private readonly waiting = new Map<string, ReturnType<typeof setTimeout>>();
  private stopped = false;

  constructor(private readonly save: (fieldId: string) => void) {}

  left(fieldId: string): void {
    if (this.stopped) return;
    clearTimeout(this.waiting.get(fieldId));
    this.waiting.set(
      fieldId,
      setTimeout(() => this.now(fieldId), AUTOSAVE_PAUSE_MS),
    );
  }

  /** Saves every field left and not saved yet, now, by `save` when given: the page may be gone. */
  flush(save = this.save): void {
    for (const fieldId of [...this.waiting.keys()]) this.now(fieldId, save);
  }

  stop(): void {
    this.stopped = true;
    for (const timer of this.waiting.values()) clearTimeout(timer);
    this.waiting.clear();
  }

  private now(fieldId: string, save = this.save): void {
    clearTimeout(this.waiting.get(fieldId));
    this.waiting.delete(fieldId);
    if (!this.stopped) save(fieldId);
  }
}
