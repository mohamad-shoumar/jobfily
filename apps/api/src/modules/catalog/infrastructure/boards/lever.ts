import type { BoardSource } from '../../application/ports/board-source.js';
import type { ParsedPosting } from '../../domain/posting.js';
import { MAX_HTML_CHARS, capped, decodeEntities, htmlToText } from '../../domain/text.js';
import { epochMilliseconds } from './posted-at.js';
import { webLink } from './posting-url.js';
import { idText } from './raw-id.js';

type Raw = Record<string, unknown>;

/** Lever boards hosted in the EU answer only on api.eu.lever.co (checked 2026-11-27). */
export type LeverRegion = 'global' | 'eu';

const HOSTS: Record<LeverRegion, string> = {
  global: 'https://api.lever.co',
  eu: 'https://api.eu.lever.co',
};

/** Places joined in the board's order, with the separator Greenhouse itself uses. */
const PLACE_SEPARATOR = '; ';

function record(value: unknown, what: string): Raw {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`Lever ${what} is not an object`);
  }
  return value as Raw;
}

function requiredText(raw: Raw, key: string): string {
  const value = raw[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Lever posting has no ${key}`);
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

/**
 * Lever's *Plain fields are already text: only whitespace is cleaned. They are never passed through
 * htmlToText, which would take a literal "<link>" in the text for a tag and drop it.
 */
function plainLines(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replaceAll(' ', ' ').replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '')
    .join('\n');
}

/** The plain field when the board filled it, else the HTML one (some postings leave the plain one empty). */
function plainOrHtml(raw: Raw, plainKey: string, htmlKey: string): string {
  const plain = raw[plainKey];
  if (typeof plain === 'string' && plain.trim() !== '') return plainLines(plain);
  const html = raw[htmlKey];
  return typeof html === 'string' ? htmlToText(html) : '';
}

function description(raw: Raw): string {
  const parts = [plainOrHtml(raw, 'descriptionPlain', 'description')];
  for (const item of Array.isArray(raw.lists) ? raw.lists : []) {
    const list = record(item, 'list');
    if (typeof list.text === 'string') parts.push(plainLines(list.text));
    if (typeof list.content === 'string') parts.push(htmlToText(list.content));
  }
  parts.push(plainOrHtml(raw, 'additionalPlain', 'additional'));
  // Each HTML part is capped by htmlToText, but plain parts are not: cap the whole description.
  return capped(parts.filter((part) => part !== '').join('\n'), MAX_HTML_CHARS);
}

function locationText(categories: Raw): string | null {
  const all = Array.isArray(categories.allLocations)
    ? categories.allLocations.map(optionalText).filter((place) => place !== null)
    : [];
  if (all.length > 0) return all.join(PLACE_SEPARATOR);
  return optionalText(categories.location);
}

function postedAt(raw: Raw): Date | null {
  return epochMilliseconds(raw.createdAt, 'Lever', 'createdAt');
}

/**
 * Lever postings API: https://github.com/lever/postings-api (public, no key). The answer is a bare
 * array of postings. One source per region; the fetch picks the one the board is hosted in.
 */
export function createLeverSource(region: LeverRegion): BoardSource {
  return {
    ats: 'lever',

    boardUrl(slug) {
      return `${HOSTS[region]}/v0/postings/${encodeURIComponent(slug)}?mode=json`;
    },

    postingsFrom(response) {
      // An unknown board answers {"ok": false, "error": "Document not found"}.
      if (!Array.isArray(response)) throw new Error('Lever response is not an array of postings');
      return response;
    },

    externalIdOf(raw) {
      return idText(raw, 'id');
    },

    parse(input, slug): ParsedPosting {
      const raw = record(input, 'posting');
      const categories = record(raw.categories ?? {}, 'categories');
      const workplaceType = optionalText(raw.workplaceType);
      const country = optionalText(raw.country);
      return {
        ats: 'lever',
        boardSlug: slug,
        externalId: requiredText(raw, 'id'),
        url: webLink(requiredText(raw, 'hostedUrl'), 'Lever', 'hostedUrl'),
        title: titleText(requiredText(raw, 'text')),
        locationText: locationText(categories),
        descriptionText: description(raw),
        postedAt: postedAt(raw),
        hints: {
          // Lever has no remote flag; workplaceType is passed on as the board gave it.
          remote: null,
          workplaceType: workplaceType === 'unspecified' ? null : workplaceType,
          department: optionalText(categories.department) ?? optionalText(categories.team),
          employmentType: optionalText(categories.commitment),
          countries: country ? [country] : [],
        },
      };
    },
  };
}

export const leverSource = createLeverSource('global');
export const leverEuSource = createLeverSource('eu');
