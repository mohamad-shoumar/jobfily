import type { Ats } from './taxonomy.js';

/**
 * One posting as read from a job board, in our words. Every board adapter turns its own JSON into this.
 * Fields a board doesn't give are null, never guessed.
 */
export interface ParsedPosting {
  ats: Ats;
  boardSlug: string;
  externalId: string;
  url: string;
  title: string;
  /** The posting's location text exactly as the board gives it, e.g. "London, UK" or "Remote - EMEA". */
  locationText: string | null;
  /** Plain text of the description: HTML removed, entities decoded, whitespace collapsed. */
  descriptionText: string;
  postedAt: Date | null;
  /** Structured hints some boards give (Ashby isRemote, Workable remote flag). Never a substitute for the text. */
  hints: {
    remote: boolean | null;
    workplaceType: string | null;
    department: string | null;
    employmentType: string | null;
    countries: string[];
  };
}
