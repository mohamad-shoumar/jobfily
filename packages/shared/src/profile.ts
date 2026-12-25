import { z } from 'zod';

/**
 * The signed-in user's profile under /me/profile: the field they work in, and the answers
 * application forms ask (where they live, how to reach them, where they may work, pay, and the
 * voluntary self-identification questions). Every answer is optional: one left out stays blank, and
 * Prepare leaves that question for the user. Nothing here is ever guessed or filled in by default.
 *
 * The CV is separate: PUT /me/resume takes the PDF itself (Content-Type: application/pdf).
 */

/**
 * The broad field of work you are in. Only `software` is supported today; the others are kept so we
 * know what people asked for.
 */
export const FIELDS = [
  'software',
  'sales_marketing',
  'finance',
  'healthcare',
  'arts_media',
  'law',
  'education_social',
] as const;
export const Field = z.enum(FIELDS);
export type Field = z.infer<typeof Field>;

/** A CV is a PDF of at most this many bytes. */
export const MAX_RESUME_BYTES = 5 * 1024 * 1024;

/** Short free text: trimmed, at most `max` characters; an empty string means "no answer". */
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === '' ? null : s))
    .nullable()
    .optional();

const countryCode = z
  .string()
  .transform((s) => s.trim().toUpperCase())
  .pipe(z.string().regex(/^[A-Z]{2}$/, 'a two-letter country code'));

const yesNo = z.boolean().nullable().optional();
const choice = <T extends readonly [string, ...string[]]>(values: T) =>
  z.enum(values).nullable().optional();

/**
 * A web address, http or https, with a real host name. "github.com/me" gets https:// in front; any
 * other scheme ("javascript:") is refused.
 */
const link = z
  .string()
  .trim()
  .max(300)
  .transform((s) => (s === '' ? null : /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`))
  .pipe(
    z
      .string()
      .regex(
        /^https?:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d{1,5})?(?:[/?#][^\s]*)?$/i,
        'a web address',
      )
      .nullable(),
  )
  .nullable()
  .optional();

/** Every voluntary question can be answered "prefer not to say". */
export const PREFER_NOT = 'prefer_not';
export const YES_NO_PREFER = ['yes', 'no', 'prefer_not'] as const;
export const GENDERS = ['woman', 'man', 'non_binary', 'other', 'prefer_not'] as const;
export const ORIENTATIONS = [
  'heterosexual',
  'gay_or_lesbian',
  'bisexual',
  'other',
  'prefer_not',
] as const;
export const ETHNICITIES = [
  'american_indian_or_alaska_native',
  'east_asian',
  'south_asian',
  'southeast_asian',
  'black_or_african',
  'hispanic_or_latino',
  'middle_eastern_or_north_african',
  'native_hawaiian_or_pacific_islander',
  'white',
  'two_or_more',
  'prefer_not',
] as const;
export const MARITAL_STATUSES = [
  'single',
  'married',
  'civil_partnership',
  'divorced',
  'widowed',
  'prefer_not',
] as const;
export const NOTICE_PERIODS = [
  'now',
  'one_week',
  'two_weeks',
  'one_month',
  'two_months',
  'three_months_or_more',
] as const;
export const TRAVEL = ['none', 'some', 'often'] as const;
export const PAY_PERIODS = ['year', 'month', 'hour'] as const;
export const ADJUSTMENTS = YES_NO_PREFER;

/** Ten billion: a year's pay in a currency of small units, such as the Vietnamese dong, fits. */
const money = z.number().int().min(0).max(10_000_000_000).nullable().optional();

/** Where you live, as application forms ask it. */
export const HomeAnswers = z.object({
  /** One line, such as "12 Example Street, Apt 4". */
  street: text(200),
  country: countryCode.nullable().optional(),
  city: text(100),
  region: text(100),
  postalCode: text(20),
  /** An IANA time zone name, such as Europe/Lisbon. */
  timeZone: z
    .string()
    .trim()
    .max(64)
    .regex(/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)*$/, 'a time zone name')
    .nullable()
    .optional(),
});

export const ContactAnswers = z.object({
  fullName: text(120),
  /** For forms that ask them apart; without them the full name is split after its first word. */
  firstName: text(60),
  lastName: text(60),
  /** With the country code; digits, spaces and + ( ) - only. */
  phone: z
    .string()
    .trim()
    .max(32)
    .transform((s) => (s === '' ? null : s))
    .pipe(
      z
        .string()
        .regex(/^\+?[0-9 ()-]{6,}$/, 'a phone number')
        .nullable(),
    )
    .nullable()
    .optional(),
  linkedin: link,
  github: link,
  website: link,
});

/** One country you would work in, and the two questions every form asks about it. */
export const WorkCountry = z.object({
  country: countryCode,
  /** "Are you legally allowed to work there now?" */
  authorized: yesNo,
  /** "Will you need a visa sponsored there, now or later?" */
  needsSponsorship: yesNo,
});
export type WorkCountry = z.infer<typeof WorkCountry>;

export const WorkAnswers = z.object({
  onsite: yesNo,
  relocate: yesNo,
  noticePeriod: choice(NOTICE_PERIODS),
  travel: choice(TRAVEL),
  /** Remote work through a contractor setup or an employer of record is fine. */
  contractorOk: yesNo,
});

export const BackgroundAnswers = z.object({
  clearance: yesNo,
  adjustments: choice(ADJUSTMENTS),
  over18: yesNo,
});

export const PayAnswers = z.object({
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'a three-letter currency code')
    .nullable()
    .optional(),
  period: choice(PAY_PERIODS),
  /** What to ask for. */
  ask: money,
  /** The lowest you would take: only you see it; it keeps an asked figure from going lower. */
  floor: money,
  /** Only for forms that ask your current pay. */
  current: money,
  currentBenefits: text(300),
});

/** Voluntary self-identification questions. Each is blank until you answer it. */
export const VoluntaryAnswers = z.object({
  gender: choice(GENDERS),
  pronouns: text(40),
  transgender: choice(YES_NO_PREFER),
  orientation: choice(ORIENTATIONS),
  ethnicity: choice(ETHNICITIES),
  hispanicOrLatino: choice(YES_NO_PREFER),
  disability: choice(YES_NO_PREFER),
  veteran: choice(YES_NO_PREFER),
  neurodivergent: choice(YES_NO_PREFER),
  /** YYYY-MM-DD. */
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'a date like 1990-01-31')
    .nullable()
    .optional(),
  maritalStatus: choice(MARITAL_STATUSES),
  religion: text(60),
  placeOfBirth: text(100),
  otherNames: text(200),
  dependants: z.number().int().min(0).max(20).nullable().optional(),
});

/** Every answer, grouped as the onboarding asks them. A group left out keeps what was saved. */
export const ProfileAnswers = z.object({
  home: HomeAnswers.optional(),
  contact: ContactAnswers.optional(),
  citizenships: z
    .array(countryCode)
    .max(10)
    .transform((items) => [...new Set(items)])
    .optional(),
  workCountries: z
    .array(WorkCountry)
    .max(30)
    .refine((rows) => new Set(rows.map((r) => r.country)).size === rows.length, 'each country once')
    .optional(),
  work: WorkAnswers.optional(),
  background: BackgroundAnswers.optional(),
  pay: PayAnswers.optional(),
  voluntary: VoluntaryAnswers.optional(),
  /** Anything else forms should know. */
  notes: text(1000),
});
export type ProfileAnswers = z.infer<typeof ProfileAnswers>;
export type ProfileAnswersInput = z.input<typeof ProfileAnswers>;

/**
 * PATCH /me/profile (a JSON body): the parts to change. Each answer group given replaces the saved
 * group whole; a group left out is kept. `onboarded: true` marks the onboarding finished. A field
 * it does not know is dropped.
 *
 * `notifyWhenFieldOpens: true` asks for one email when your field gets jobs; `false` takes that
 * back. It is only for a field Joblify has no jobs in yet: asking while the field is software or
 * none is refused. Changing the field takes the request back, unless the same patch asks again.
 */
export const ProfilePatch = z.object({
  field: Field.nullable().optional(),
  answers: ProfileAnswers.optional(),
  onboarded: z.literal(true).optional(),
  notifyWhenFieldOpens: z.boolean().optional(),
});
export type ProfilePatch = z.infer<typeof ProfilePatch>;
export type ProfilePatchInput = z.input<typeof ProfilePatch>;

/** The stored CV, without its bytes (GET /me/resume gives the PDF itself). */
export const ResumeInfo = z.object({
  fileName: z.string(),
  sizeBytes: z.number().int(),
  uploadedAt: z.string(),
});
export type ResumeInfo = z.infer<typeof ResumeInfo>;

/** GET /me/profile and the answer to PATCH /me/profile. A user with no profile yet gets the empty one. */
export const ProfileResponse = z.object({
  field: Field.nullable(),
  answers: ProfileAnswers,
  resume: ResumeInfo.nullable(),
  onboardedAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
  /** Whether you asked to be emailed when your field gets jobs. */
  notifyWhenFieldOpens: z.boolean(),
});
export type ProfileResponse = z.infer<typeof ProfileResponse>;
