import { companyKey } from './company.js';
import { placeKey } from './place.js';
import { titleKey } from './title.js';

export interface DedupInput {
  company: string;
  title: string;
  locationText: string | null;
}

/**
 * The first test of one job per opening (data rule 2): `company|title|place`, each part cleaned so
 * the postings of one opening on different boards, or re-posted, get the same key. Two openings may
 * share a key too, so the pair rule (same-opening.ts, ADR 013) also compares their text and
 * requisitions. See `companyKey`, `titleKey` and `placeKey` for each part's rules.
 * "Senior Backend Engineer (m/w/d)" in "Berlin, Germany" at "CarOnSale" ->
 * "caronsale|senior backend engineer|berlin".
 */
export function dedupKey({ company, title, locationText }: DedupInput): string {
  return `${companyKey(company)}|${titleKey(title, locationText)}|${placeKey(locationText)}`;
}
