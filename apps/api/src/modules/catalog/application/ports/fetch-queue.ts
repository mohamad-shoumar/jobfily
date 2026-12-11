/** Port: queues fetch jobs, one per board. */
export interface FetchQueue {
  enqueueFetch(boardId: string): Promise<void>;
}
