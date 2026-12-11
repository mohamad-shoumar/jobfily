/** A saved work history: the entries as stored, not yet read through the contract. */
export interface StoredWorkHistory {
  work: readonly unknown[];
  education: readonly unknown[];
  updatedAt: Date;
}

/** Port, per user (data rule 7): every method takes the user's id first and touches only their row. */
export interface WorkHistoryStore {
  find(userId: string): Promise<StoredWorkHistory | null>;
  /** Replaces the user's whole history. */
  save(userId: string, history: StoredWorkHistory): Promise<void>;
}
