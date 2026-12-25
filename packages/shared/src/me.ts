import { z } from 'zod';
import {
  countryCode,
  MAX_FILTER_CHOICES,
  MAX_FILTER_COUNTRIES,
  MAX_POSTED_WITHIN_DAYS,
  ShortlistArrangement,
  ShortlistJob,
  ShortlistLevel,
  ShortlistQuery,
  ShortlistResponse,
  ShortlistRole,
} from './shortlist.js';
import { ApplicationStage } from './tracker.js';

/**
 * The signed-in user's own shortlist things, under /me: the saved filters, the jobs they marked
 * "not for me", and their shortlist read with both.
 */

/** At most this many skills are saved; the shortlist ranks by them. */
export const MAX_SAVED_SKILLS = 50;

/** A JSON list: each item once, in the order given. */
const uniqueList = <T extends z.ZodType<string>>(item: T, max = MAX_FILTER_CHOICES) =>
  z
    .array(item)
    .max(max)
    .transform((items) => [...new Set(items)]);

/**
 * PUT /me/filters (a JSON body) and GET /me/filters: one saved set of filters per user, the same
 * filters GET /shortlist takes. Roles are required (data rule 8); no date leaves it to the api
 * (the last 30 days). A field it does not know, such as a user id, is dropped.
 */
export const SavedFilters = z.object({
  roles: z
    .array(ShortlistRole)
    .min(1, 'pick at least one role (data rule 8)')
    .max(MAX_FILTER_CHOICES)
    .transform((items) => [...new Set(items)]),
  levels: uniqueList(ShortlistLevel).default([]),
  /** ISO 3166-1 alpha-2 codes, in any case; stored upper case. */
  countries: z
    .array(
      z
        .string()
        .transform(countryCode)
        .pipe(z.string().regex(/^[A-Z]{2}$/, 'a two-letter country code')),
    )
    .max(MAX_FILTER_COUNTRIES)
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

/**
 * A job on your own shortlist. `stage` is where it stands on your tracker, and `keptAnswers` how many
 * answers its card holds, which go when the card is removed; both are absent when it has no card.
 */
export const MyShortlistJob = ShortlistJob.extend({
  stage: ApplicationStage.optional(),
  keptAnswers: z.number().int().min(0).optional(),
});
export type MyShortlistJob = z.infer<typeof MyShortlistJob>;

/** GET /me/shortlist: the page, the filters it applied, and saved skills the registry no longer has. */
export const MyShortlistResponse = ShortlistResponse.extend({
  jobs: z.array(MyShortlistJob),
  filters: SavedFilters.omit({ postedWithinDays: true }).extend({ postedWithinDays: z.number() }),
  /** Saved skills the skill registry has since retired: left out of the ranking, named here. */
  retiredSkills: z.array(z.string()),
});
export type MyShortlistResponse = z.infer<typeof MyShortlistResponse>;

/**
 * GET /me/jobs/hidden: the jobs you marked "not for me", newest first. Hiding a job
 * (POST /me/jobs/:id/hide) takes no fields, so there is no reason or note to list.
 */
export const HiddenJobsResponse = z.object({
  jobs: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      company: z.string(),
      hiddenAt: z.string(),
    }),
  ),
});
export type HiddenJobsResponse = z.infer<typeof HiddenJobsResponse>;
