import type { BoardSource } from '../../application/ports/board-source.js';
import type { ParsedPosting } from '../../domain/posting.js';
import { decodeEntities, htmlToText } from '../../domain/text.js';
import { dateTimeWithOffset } from './posted-at.js';
import { webLink } from './posting-url.js';
import { idText } from './raw-id.js';

type Raw = Record<string, unknown>;

function record(value: unknown, what: string): Raw {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`Greenhouse ${what} is not an object`);
  }
  return value as Raw;
}

function requiredText(raw: Raw, key: string): string {
  const value = raw[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Greenhouse posting has no ${key}`);
  }
  return value;
}

/** A title is text with entities ("&amp;"), not HTML: a literal "<HR>" in it is kept. */
function titleText(title: string): string {
  return decodeEntities(title).replace(/\s+/g, ' ').trim();
}

function optionalText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** first_published only: updated_at changes on any edit, so it is not when the job was posted. */
function postedAt(raw: Raw): Date | null {
  return dateTimeWithOffset(raw.first_published, 'Greenhouse', 'first_published');
}

/**
 * Greenhouse job boards: https://developers.greenhouse.io/job-board.html (public, no key).
 * `content=true` adds each description, as HTML escaped once more.
 */
export const greenhouseSource: BoardSource = {
  ats: 'greenhouse',

  boardUrl(slug) {
    return `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=true`;
  },

  postingsFrom(response) {
    const jobs = (response as { jobs?: unknown } | null)?.jobs;
    if (
      typeof response !== 'object' ||
      response === null ||
      Array.isArray(response) ||
      !Array.isArray(jobs)
    ) {
      throw new Error('Greenhouse response has no jobs list');
    }
    return jobs;
  },

  externalIdOf(raw) {
    return idText(raw, 'id');
  },

  parse(input, slug): ParsedPosting {
    const raw = record(input, 'posting');
    const id = raw.id;
    if (typeof id !== 'number' && (typeof id !== 'string' || id === '')) {
      throw new Error('Greenhouse posting has no id');
    }
    const location = raw.location === null ? null : record(raw.location ?? {}, 'location');
    const departments = Array.isArray(raw.departments) ? raw.departments : [];
    const firstDepartment = departments[0] as { name?: unknown } | undefined;
    return {
      ats: 'greenhouse',
      boardSlug: slug,
      externalId: String(id),
      url: webLink(requiredText(raw, 'absolute_url'), 'Greenhouse', 'absolute_url'),
      title: titleText(requiredText(raw, 'title')),
      locationText: optionalText(location?.name),
      descriptionText: htmlToText(typeof raw.content === 'string' ? raw.content : ''),
      postedAt: postedAt(raw),
      hints: {
        remote: null,
        workplaceType: null,
        department: optionalText(firstDepartment?.name),
        employmentType: null,
        countries: [],
      },
    };
  },
};
