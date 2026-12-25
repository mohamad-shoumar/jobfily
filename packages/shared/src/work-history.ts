import { z } from 'zod';

/**
 * The jobs and schools application forms ask for (/me/work-history), in the order shown. The user
 * edits it by hand, or their assistant fills it in from their CV over MCP. Never guessed.
 */

const line = (max: number) => z.string().trim().min(1).max(max);
const optionalLine = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === '' ? null : s))
    .nullable()
    .default(null);

/** YYYY-MM; forms that ask for a day get the first. */
export const YearMonth = z.string().regex(/^(19|20)\d{2}-(0[1-9]|1[0-2])$/, 'a month like 2023-04');

const inOrder = (row: { start: string | null; end: string | null }) =>
  row.start === null || row.end === null || row.start <= row.end;
const IN_ORDER = { message: 'ends before it starts', path: ['end'] };

export const WorkEntry = z
  .object({
    company: line(150),
    title: line(150),
    location: optionalLine(150),
    start: YearMonth.nullable().default(null),
    /** Null with `current`: still there. Null without it: not given. */
    end: YearMonth.nullable().default(null),
    current: z.boolean().default(false),
    description: optionalLine(4000),
  })
  .refine(inOrder, IN_ORDER)
  .refine((row) => !(row.current && row.end !== null), {
    message: 'a current job has no end',
    path: ['end'],
  });
export type WorkEntry = z.infer<typeof WorkEntry>;

export const EducationEntry = z
  .object({
    school: line(200),
    degree: optionalLine(150),
    field: optionalLine(150),
    start: YearMonth.nullable().default(null),
    end: YearMonth.nullable().default(null),
  })
  .refine(inOrder, IN_ORDER);
export type EducationEntry = z.infer<typeof EducationEntry>;

/** The whole list: a save replaces it. */
export const WorkHistory = z.object({
  work: z.array(WorkEntry).max(30),
  education: z.array(EducationEntry).max(15),
});
export type WorkHistory = z.infer<typeof WorkHistory>;
export type WorkHistoryInput = z.input<typeof WorkHistory>;

/**
 * PUT /me/work-history's body. `basedOn` is the `updatedAt` the writer started from, null when
 * nothing was saved yet: if another has been saved since, nothing is written and the answer is 409
 * `changed`. Without it, the save always replaces.
 */
export const ReplaceWorkHistory = WorkHistory.extend({
  basedOn: z.iso.datetime().nullable().optional(),
});
export type ReplaceWorkHistory = z.infer<typeof ReplaceWorkHistory>;

/** GET /me/work-history; `updatedAt` is null when nothing was saved yet. */
export const WorkHistoryResponse = z.object({
  work: z.array(WorkEntry),
  education: z.array(EducationEntry),
  updatedAt: z.string().nullable(),
});
export type WorkHistoryResponse = z.infer<typeof WorkHistoryResponse>;
