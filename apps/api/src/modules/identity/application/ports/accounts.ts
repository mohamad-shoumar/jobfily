export interface Account {
  id: string;
  email: string;
  createdAt: Date;
}

/** Port, per user (data rule 7): every method takes the user's id first and touches only their rows. */
export interface Accounts {
  find(userId: string): Promise<Account | null>;
  /**
   * Deletes the user; their identities and sessions go with them (on delete cascade), and so do the
   * rows keyed by their email (unused email links, rate-limit windows). False when there was no user.
   */
  delete(userId: string): Promise<boolean>;
}
