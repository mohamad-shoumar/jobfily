import type { ParsedPosting } from '../domain/posting.js';
import type { BoardSource } from './ports/board-source.js';

export interface ParseFailure {
  index: number;
  reason: string;
}

/** Parses every raw posting of one board; a posting that throws is recorded and skipped, never fatal. */
export function parseEach(
  source: BoardSource,
  slug: string,
  raws: unknown[],
): { postings: ParsedPosting[]; failures: ParseFailure[] } {
  const postings: ParsedPosting[] = [];
  const failures: ParseFailure[] = [];
  raws.forEach((raw, index) => {
    try {
      postings.push(source.parse(raw, slug));
    } catch (error) {
      failures.push({ index, reason: error instanceof Error ? error.message : String(error) });
    }
  });
  return { postings, failures };
}
