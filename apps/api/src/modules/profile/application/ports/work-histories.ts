/** A saved work history: the entries as stored, not yet read through the contract. */
export interface StoredWorkHistory {
  work: readonly unknown[];
  education: readonly unknown[];
  updatedAt: Date;
}

/** Port, per user (data rule 7): every method takes the user's id first and touches only their row. */
export interface WorkHistoryStore {
  find(userId: string): Promise<StoredWorkHistory | null>;
  /**
   * Replaces the user's whole history, in one step with the check that the stored one is still that
   * of `basedOn` (its `updatedAt`, or null for none); without `basedOn` there is no check. Answers
   * when what is stored was saved, or 'changed' when it is another's and stays. The same lists as
   * stored are never written again, and never 'changed': they say what the writer wanted.
   */
  save(
    userId: string,
    history: StoredWorkHistory,
    basedOn?: Date | null,
  ): Promise<Date | 'changed'>;
}
