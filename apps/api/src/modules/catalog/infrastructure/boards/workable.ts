import { z } from 'zod';
import type { BoardSource } from '../../application/ports/board-source.js';
import type { ParsedPosting } from '../../domain/posting.js';
import { decodeEntities, htmlToText } from '../../domain/text.js';
import { day } from './posted-at.js';
import { webLink } from './posting-url.js';
import { idText, unreadable } from './raw-id.js';

const API = 'https://apply.workable.com/api/v1/widget/accounts';

const Response = z.object({
  // `name` is required so another board's {jobs} is refused; null is allowed (seen on one live board only).
  name: z.string().nullable(),
  jobs: z.array(z.record(z.string(), z.unknown())),
});

const Location = z.object({
  city: z.string().nullish(),
  region: z.string().nullish(),
  country: z.string().nullish(),
});

const Posting = z.object({
  shortcode: z.string().min(1),
  title: z.string().trim().min(1),
  url: z.string().min(1),
  locations: z.array(Location).nullish(),
  telecommuting: z.boolean().nullish(),
  published_on: z.string().nullish(),
  department: z.string().nullish(),
  employment_type: z.string().nullish(),
  description: z.string().nullish(),
});

type Row = Record<string, unknown>;

/**
 * Workable's public widget API (no key). It lists a posting once per location, every row with
 * the same shortcode (389 shortcodes in the 2026-11-28 fetch, up to 6 rows each), so postingsFrom
 * folds those rows into one posting carrying all their locations. The only remote field is
 * `telecommuting`; there is no workplace type. No posting had no published_on, and every row had a locations entry.
 */
export class WorkableSource implements BoardSource {
  readonly ats = 'workable' as const;

  boardUrl(slug: string): string {
    return `${API}/${encodeURIComponent(slug)}?details=true`;
  }

  postingsFrom(response: unknown): unknown[] {
    const parsed = Response.safeParse(response);
    if (!parsed.success) {
      throw new Error(`not a workable board response: ${z.prettifyError(parsed.error)}`);
    }
    const byShortcode = new Map<string, Row>();
    const postings: Row[] = [];
    for (const job of parsed.data.jobs) {
      const code = job.shortcode;
      const first = typeof code === 'string' ? byShortcode.get(code) : undefined;
      if (!first) {
        // A row without a shortcode is passed on alone; parse refuses it.
        const copy = { ...job };
        if (typeof code === 'string') byShortcode.set(code, copy);
        postings.push(copy);
        continue;
      }
      first.locations = [...asArray(first.locations), ...asArray(job.locations)];
    }
    return postings;
  }

  externalIdOf(raw: unknown): string | null {
    return idText(raw, 'shortcode');
  }

  parse(raw: unknown, slug: string): ParsedPosting {
    const parsed = Posting.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`Workable posting has no readable ${unreadable(parsed.error)}`);
    }
    const p = parsed.data;
    const title = decodeEntities(p.title).replace(/\s+/g, ' ').trim();
    const locations = p.locations ?? [];
    const places = distinct(locations.map(placeText));
    return {
      ats: 'workable',
      boardSlug: slug,
      externalId: p.shortcode,
      url: webLink(p.url, 'Workable', 'url'),
      title,
      locationText: places.length ? places.join(' / ') : null,
      descriptionText: htmlToText(p.description ?? ''),
      postedAt: day(p.published_on, 'Workable', 'published_on'),
      hints: {
        remote: p.telecommuting ?? null,
        workplaceType: null,
        department: p.department?.trim() || null,
        employmentType: p.employment_type || null,
        countries: distinct(locations.map((l) => l.country)),
      },
    };
  }
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** "Wellington, Wellington Region, New Zealand"; a region that repeats the city is said once. */
function placeText(l: z.infer<typeof Location>): string {
  const parts = distinct([l.city, l.region, l.country]);
  return parts.join(', ');
}

/** Trimmed, non-empty and each once, in the board's order. */
function distinct(values: (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  for (const v of values) {
    const s = v?.trim();
    if (s) seen.add(s);
  }
  return [...seen];
}
