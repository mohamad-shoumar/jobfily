export interface SessionSummary {
  id: string;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
}

/** Port, per user (data rule 7): every method takes the user's id first and touches only their rows. */
export interface Sessions {
  /** The user's live sessions, newest first. */
  list(userId: string, now: Date): Promise<SessionSummary[]>;
  /** Revokes one of the user's live sessions. False when the user has no such live session. */
  revoke(userId: string, sessionId: string, now: Date): Promise<boolean>;
  /** Revokes every live session of the user; how many. */
  revokeAll(userId: string, now: Date): Promise<number>;
}
