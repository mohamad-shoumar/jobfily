import type { StoredProfile } from '../../domain/profile.js';

/** Port, per user (data rule 7): every method takes the user's id first and touches only their row. */
export interface ProfileStore {
  find(userId: string): Promise<StoredProfile | null>;
  /**
   * Saves `update(current)` as the user's profile, where `current` is the saved one, or an empty one
   * created at `at` when there is none. The row is held until the save, so two changes at once
   * never lose one another's groups. When `update` throws, nothing is saved, not even a new row.
   */
  change(
    userId: string,
    at: Date,
    update: (current: StoredProfile) => StoredProfile,
  ): Promise<StoredProfile>;
}
