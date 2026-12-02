import type { z } from 'zod';

/**
 * A raw posting's id under `key`: a non-empty string, or a number as text; otherwise null.
 * Shared by the adapters' `externalIdOf`, which must never throw.
 */
export function idText(raw: unknown, key: string): string | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const id = (raw as Record<string, unknown>)[key];
  if (typeof id === 'number' && Number.isFinite(id)) return String(id);
  return typeof id === 'string' && id !== '' ? id : null;
}

/** The fields a zod parse refused, in our words: "id", "title, jobUrl". */
export function unreadable(error: z.ZodError): string {
  return [
    ...new Set(error.issues.map((issue) => issue.path.map(String).join('.') || 'posting')),
  ].join(', ');
}
