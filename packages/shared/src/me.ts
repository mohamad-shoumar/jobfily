import { z } from 'zod';
import {
  MAX_POSTED_WITHIN_DAYS,
  ShortlistArrangement,
  ShortlistLevel,
  ShortlistQuery,
  ShortlistResponse,
  ShortlistRole,
} from './shortlist.js';

/**
 * The signed-in user's own shortlist things, under /me: the saved filters, the jobs they marked
 * "not for me", and their shortlist read with both.
 */

/** At most this many skills are saved; the shortlist ranks by them. */
export const MAX_SAVED_SKILLS = 50;

/** A JSON list: each item once, in the order given. */
const uniqueList = <T extends z.ZodType<string>>(item: T, max?: number) => {
  const array = z.array(item);
  return (max === undefined ? array : array.max(max)).transform((items) => [...new Set(items)]);
};

/**
 * PUT /me/filters (a JSON body) and GET /me/filters: one saved set of filters per user, the same
 * filters GET /shortlist takes. Roles are required (data rule 8); no date leaves it to the api
 * (the last 30 days). A field it does not know, such as a user id, is dropped.
 */
export const SavedFilters = z.object({
  roles: z
    .array(ShortlistRole)
    .min(1, 'pick at least one role (data rule 8)')
    .transform((items) => [...new Set(items)]),
  levels: uniqueList(ShortlistLevel).default([]),
  /** ISO 3166-1 alpha-2 codes, in any case; stored upper case. */
  countries: z
    .array(
      z
        .string()
        .transform((s) => s.trim().toUpperCase())
        .pipe(z.string().regex(/^[A-Z]{2}$/, 'a two-letter country code')),
    )
    .max(250)
    .transform((items) => [...new Set(items)])
    .default([]),
  remote: z.boolean().default(false),
  arrangements: uniqueList(ShortlistArrangement).default([]),
  /** Skills by name or alias; the api stores each under the skill registry's name. */
  skills: uniqueList(z.string().trim().min(1).max(60), MAX_SAVED_SKILLS).default([]),
  postedWithinDays: z.number().int().min(1).max(MAX_POSTED_WITHIN_DAYS).nullable().default(null),
});
export type SavedFilters = z.infer<typeof SavedFilters>;
export type SavedFiltersInput = z.input<typeof SavedFilters>;

/** GET /me/filters: the saved filters, and when they were last changed. */
export const SavedFiltersResponse = SavedFilters.extend({ updatedAt: z.string() });
export type SavedFiltersResponse = z.infer<typeof SavedFiltersResponse>;

/**
 * GET /me/shortlist's query parameters: any filter of GET /shortlist, read the same way, overrides
 * the saved one for that request only. A filter the query does not name is absent, so the saved
 * one applies.
 */
export const ShortlistOverrides = ShortlistQuery.partial();
export type ShortlistOverrides = z.infer<typeof ShortlistOverrides>;

/** GET /me/shortlist: the page, the filters it applied, and saved skills the registry no longer has. */
export const MyShortlistResponse = ShortlistResponse.extend({
  filters: SavedFilters.omit({ postedWithinDays: true }).extend({ postedWithinDays: z.number() }),
  /** Saved skills the skill registry has since retired: left out of the ranking, named here. */
  retiredSkills: z.array(z.string()),
});
export type MyShortlistResponse = z.infer<typeof MyShortlistResponse>;

/** Why a job is "not for me". A short fixed list (data rule 5), plus an optional note. */
export const HIDE_REASONS = [
  'wrong_role',
  'wrong_level',
  'wrong_place',
  'wrong_stack',
  'company',
  'other',
] as const;
export const HideReason = z.enum(HIDE_REASONS);
export type HideReason = z.infer<typeof HideReason>;

export const MAX_HIDE_NOTE_LENGTH = 500;

/** POST /me/jobs/:id/hide. A blank note is no note. */
export const HideJobRequest = z.object({
  reason: HideReason,
  note: z
    .string()
    .trim()
    .max(MAX_HIDE_NOTE_LENGTH)
    .nullish()
    .transform((note) => (note ? note : null)),
});
export type HideJobRequest = z.infer<typeof HideJobRequest>;
export type HideJobRequestInput = z.input<typeof HideJobRequest>;

/** GET /me/jobs/hidden: the jobs you marked "not for me", newest first. */
export const HiddenJobsResponse = z.object({
  jobs: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      company: z.string(),
      reason: HideReason,
      note: z.string().nullable(),
      hiddenAt: z.string(),
    }),
  ),
});
export type HiddenJobsResponse = z.infer<typeof HiddenJobsResponse>;
