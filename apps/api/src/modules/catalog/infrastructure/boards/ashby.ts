import { z } from 'zod';
import type { BoardSource } from '../../application/ports/board-source.js';
import type { ParsedPosting } from '../../domain/posting.js';
import { decodeEntities, htmlToText } from '../../domain/text.js';
import { dateTimeWithOffset } from './posted-at.js';
import { webLink } from './posting-url.js';
import { idText, unreadable } from './raw-id.js';

const API = 'https://api.ashbyhq.com/posting-api/job-board';

const Response = z.object({
  apiVersion: z.union([z.string(), z.number()]),
  jobs: z.array(z.record(z.string(), z.unknown())),
});

const Address = z
  .object({ postalAddress: z.object({ addressCountry: z.string().nullish() }).nullish() })
  .nullish();

const Posting = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1),
  jobUrl: z.string().min(1),
  location: z.string().nullish(),
  address: Address,
  secondaryLocations: z
    .array(z.object({ location: z.string().nullish(), address: Address }))
    .nullish(),
  publishedAt: z.string().nullish(),
  isRemote: z.boolean().nullish(),
  workplaceType: z.string().nullish(),
  department: z.string().nullish(),
  employmentType: z.string().nullish(),
  descriptionHtml: z.string().nullish(),
});

/**
 * Ashby's public posting API (no key). Facts from the 2026-11-28 fetch of 65,013 postings:
 * isRemote is true on every Hybrid posting as well as Remote ones, and null with workplaceType
 * on 8,516; both are passed on as given. descriptionPlain upper-cases headings, so the text comes
 * from descriptionHtml. No posting had isListed false, an empty location or no publishedAt.
 */
export class AshbySource implements BoardSource {
  readonly ats = 'ashby' as const;

  boardUrl(slug: string): string {
    return `${API}/${encodeURIComponent(slug)}?includeCompensation=true`;
  }

  postingsFrom(response: unknown): unknown[] {
    const parsed = Response.safeParse(response);
    if (!parsed.success) {
      throw new Error(`not an ashby board response: ${z.prettifyError(parsed.error)}`);
    }
    // An unlisted posting is hidden from the company's own board, so it is not offered to anyone.
    return parsed.data.jobs.filter((job) => job.isListed !== false);
  }

  externalIdOf(raw: unknown): string | null {
    return idText(raw, 'id');
  }

  parse(raw: unknown, slug: string): ParsedPosting {
    const parsed = Posting.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`Ashby posting has no readable ${unreadable(parsed.error)}`);
    }
    const p = parsed.data;
    const title = cleanTitle(p.title);
    const secondary = p.secondaryLocations ?? [];
    const places = distinct([p.location, ...secondary.map((s) => s.location)]);
    const countries = distinct(
      [p.address, ...secondary.map((s) => s.address)].map((a) => a?.postalAddress?.addressCountry),
    );
    return {
      ats: 'ashby',
      boardSlug: slug,
      externalId: p.id,
      url: webLink(p.jobUrl, 'Ashby', 'jobUrl'),
      title,
      locationText: places.length ? places.join(' / ') : null,
      descriptionText: htmlToText(p.descriptionHtml ?? ''),
      postedAt: dateTimeWithOffset(p.publishedAt, 'Ashby', 'publishedAt'),
      hints: {
        remote: p.isRemote ?? null,
        workplaceType: p.workplaceType || null,
        department: p.department?.trim() || null,
        employmentType: p.employmentType || null,
        countries,
      },
    };
  }
}

function cleanTitle(title: string): string {
  return decodeEntities(title).replace(/\s+/g, ' ').trim();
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
