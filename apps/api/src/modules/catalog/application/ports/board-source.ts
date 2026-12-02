import type { ParsedPosting } from '../../domain/posting.js';
import type { Ats } from '../../domain/taxonomy.js';

/**
 * One job board API (Greenhouse, Ashby, Lever, Workable). Adapters are pure translators:
 * the HTTP call is made by the fetch use case through HttpClient, so adapters are tested
 * on recorded real responses with no network.
 */
export interface BoardSource {
  readonly ats: Ats;
  /** The public URL that lists one board's open postings. */
  boardUrl(slug: string): string;
  /** The raw postings inside one board response. Throws when the response is not this board's shape. */
  postingsFrom(response: unknown): unknown[];
  /** One raw posting in our words. Throws on a posting it can't read; parseEach keeps that to one posting. */
  parse(raw: unknown, slug: string): ParsedPosting;
  /**
   * Only the id of one raw posting, or null when it has none. Never throws: the fetch uses it to
   * keep a posting `parse` refused from reading as closed.
   */
  externalIdOf(raw: unknown): string | null;
}

/** Port for outbound HTTP. The adapter paces requests per host (polite fetch, honest user agent). */
export interface HttpClient {
  getJson(url: string): Promise<unknown>;
}
