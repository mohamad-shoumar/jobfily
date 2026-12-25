/** Port: what users did with a job. The catalog only ever moves it, and never reads it. */
export interface UserWork {
  /**
   * Gives every user's card on job `from`, with its answers and last fill, and every "not for me", to
   * job `to`. A user who has a card on `to`, or hid it, keeps both jobs as they are.
   */
  carry(from: string, to: string): Promise<void>;
}
