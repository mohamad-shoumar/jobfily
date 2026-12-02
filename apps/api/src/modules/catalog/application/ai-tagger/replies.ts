import { z } from 'zod';
import type { ModelTags } from '../../domain/tagger/merge-tags.js';
import type { TitleVerdict } from '../../domain/tagger/routing.js';
import { ARRANGEMENTS, LEVELS, NOT_DEVELOPER, NOT_STATED, ROLES } from '../../domain/taxonomy.js';

/**
 * The model's reply is untrusted text. It becomes tags only through these schemas: every closed
 * field must be one of its fixed values, quotes are bounded strings, and unknown keys are dropped.
 * A field that breaks its schema is null (the merge then falls back to the code tag for it); a reply
 * that is not a JSON object is refused as a whole. Quotes are checked against the posting later, by
 * mergeTags; until then nothing from the reply reaches storage or a page.
 */

/** A quote is a few words; anything longer is not a quote. */
export const MAX_QUOTE_CHARS = 400;
/** More skills than any posting names (the longest tune posting has about 60). */
export const MAX_SKILLS = 120;

const quote = z.string().max(MAX_QUOTE_CHARS).nullable().default(null);

function tag<T extends z.ZodType>(value: T) {
  return z.object({ value: z.union([value, z.literal(NOT_STATED)]), quote });
}

const FIELDS = {
  role: tag(z.enum([...ROLES, NOT_DEVELOPER])),
  level: tag(z.enum(LEVELS)),
  yearsMin: tag(z.number().int().min(0).max(50)),
  arrangement: tag(z.enum(ARRANGEMENTS)),
  countries: tag(
    z
      .array(
        z
          .string()
          .transform((code) => code.trim().toUpperCase())
          .pipe(z.string().regex(/^([A-Z]{2}|\*)$/)),
      )
      .min(1)
      .max(60),
  ),
};

const Skill = z.object({
  name: z.string().trim().min(1).max(80),
  quote: z.string().min(1).max(MAX_QUOTE_CHARS),
});

function json(content: string): Record<string, unknown> | null {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return null;
  }
  return typeof data === 'object' && data !== null && !Array.isArray(data)
    ? (data as Record<string, unknown>)
    : null;
}

function field<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> | null {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function skills(value: unknown): ModelTags['skills'] {
  if (!Array.isArray(value)) return null;
  return value
    .slice(0, MAX_SKILLS)
    .map((item) => field(Skill, item))
    .filter((s) => s !== null);
}

/** A full read's reply as model tags, or null when it is not a JSON object. */
export function parseReadReply(content: string): ModelTags | null {
  const data = json(content);
  if (data === null) return null;
  return {
    role: field(FIELDS.role, data.role),
    level: field(FIELDS.level, data.level),
    yearsMin: field(FIELDS.yearsMin, data.yearsMin),
    arrangement: field(FIELDS.arrangement, data.arrangement),
    countries: field(FIELDS.countries, data.countries),
    skills: skills(data.skills),
  };
}

const TitleReply = z.object({ developer: z.enum(['yes', 'no', 'unsure']) });
const VERDICTS = { yes: 'developer', no: 'not_developer', unsure: 'unsure' } as const;

/** The title check's reply, or null when it is not one of the three answers. */
export function parseTitleReply(content: string): TitleVerdict | null {
  const parsed = TitleReply.safeParse(json(content));
  return parsed.success ? VERDICTS[parsed.data.developer] : null;
}
