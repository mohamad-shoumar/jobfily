import type { Clock } from '../../../shared/clock.js';
import { noReplyCutoff } from '../domain/card.js';

export const NO_REPLY_QUEUE = 'tracker.no-reply';
/** Every day at 05:00 UTC, after the clean-up of expired rows. */
export const NO_REPLY_CRON = '0 5 * * *';

/** Port: Applied cards with no reply, of every user. Not per user: see KyselyNoReplyCards. */
export interface NoReplyCards {
  /** Closes at most `limit` Applied cards last changed at `cutoff` or before; says how many. */
  closeBatch(cutoff: Date, at: Date, limit: number): Promise<number>;
}

/**
 * Closes, as `no_reply`, every Applied card nothing has changed on for NO_REPLY_DAYS, a batch per
 * statement, so no lock is held for long. Run again, it finds none. A reply that comes later is a
 * move by hand, like any other.
 */
export class CloseNoReply {
  constructor(
    private readonly cards: NoReplyCards,
    private readonly clock: Clock,
    private readonly options: { batchSize: number } = { batchSize: 1000 },
  ) {}

  /** How many cards it closed. */
  async execute(): Promise<number> {
    const now = this.clock.now();
    const cutoff = noReplyCutoff(now);
    let closed = 0;
    for (;;) {
      const batch = await this.cards.closeBatch(cutoff, now, this.options.batchSize);
      closed += batch;
      if (batch < this.options.batchSize) return closed;
    }
  }
}
