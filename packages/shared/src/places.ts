import { z } from 'zod';

/**
 * City search for the onboarding's "Where do you live" step: GET /places?q=<text>&country=<ISO2>.
 * It needs a session. The cities come from GeoNames (cities with 15,000 people or more, CC BY 4.0).
 */

/** The longest search text; a longer one is a 400. */
export const PLACE_QUERY_MAX = 60;
/** The most places one search answers. */
export const PLACE_RESULTS_MAX = 8;

const ISO2 = /^[A-Z]{2}$/;

export const PlaceSearchQuery = z.object({
  /** The start of a city's name, or of a word in it. Under 2 letters answers an empty list. */
  q: z.string().trim().max(PLACE_QUERY_MAX),
  /** Only cities in this country (two letters, any case). Empty means any country. */
  country: z
    .string()
    .transform((s) => s.trim().toUpperCase())
    .transform((s) => (s === '' ? undefined : s))
    .pipe(z.string().regex(ISO2, 'a two-letter country code').optional())
    .optional(),
});
export type PlaceSearchQuery = z.infer<typeof PlaceSearchQuery>;
export type PlaceSearchQueryInput = z.input<typeof PlaceSearchQuery>;

export const Place = z.object({
  /** The city's name as written there, accents included: "São Paulo". */
  city: z.string(),
  /** The state, province or region it is in, or null when the data has none. */
  region: z.string().nullable(),
  /** ISO 3166-1 alpha-2, upper case. */
  country: z.string().regex(ISO2),
});
export type Place = z.infer<typeof Place>;

/**
 * Exact names first, then names that start with the text, then names with a word that does; each
 * group largest population first.
 */
export const PlaceSearchResponse = z.object({
  places: z.array(Place).max(PLACE_RESULTS_MAX),
});
export type PlaceSearchResponse = z.infer<typeof PlaceSearchResponse>;
