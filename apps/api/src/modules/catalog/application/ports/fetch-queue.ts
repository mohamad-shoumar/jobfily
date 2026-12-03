/** Port: queues fetch jobs, one per board. */
export interface FetchQueue {
  /** With `aiBackfillSince`, the fetch also queues the AI tagger for unchanged recent postings. */
  enqueueFetch(boardId: string, options?: { aiBackfillSince?: Date }): Promise<void>;
}
