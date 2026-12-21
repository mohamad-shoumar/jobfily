/** One posting's share of a day's cap, held while its model calls run. */
export interface Reservation {
  id: string;
  day: string;
  amountUsd: number;
}

/** What one posting's model calls cost, at API list price as the provider reported it, and their tokens. */
export interface Settlement {
  costUsd: number;
  calls: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
}

/** One UTC day's spend: settled costs plus reservations still open. */
export interface DaySpend {
  day: string;
  spentUsd: number;
  /** Postings read (reservations made) that day. */
  postings: number;
  /** Model calls settled that day. */
  calls: number;
}

/**
 * Port: the catalog model's spend by UTC day, and the daily cap on it. `reserve` checks the day's
 * total and writes the reservation as one step that no other worker can interleave with.
 */
export interface SpendLedger {
  /**
   * Reserves `amountUsd` of `day` for one posting, unless the day's total plus it would pass `capUsd`:
   * then nothing is written and the answer is null. `postingId` is null for a batch of form
   * questions (autofill's categorize-questions), which shares the cap.
   */
  reserve(request: {
    day: string;
    postingId: string | null;
    amountUsd: number;
    capUsd: number;
    at: Date;
  }): Promise<Reservation | null>;
  /** Replaces a reservation with what the calls cost. */
  settle(reservationId: string, settlement: Settlement, at: Date): Promise<void>;
  /** Takes an open reservation back: the model was never asked. */
  release(reservationId: string): Promise<void>;
  total(day: string): Promise<DaySpend>;
}
