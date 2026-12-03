import type { ShortlistField, ShortlistReason } from '@jobfily/shared';

const FILTER_NAMES: Record<ShortlistReason['filter'], string> = {
  role: 'role',
  level: 'level',
  place: 'place',
  arrangement: 'arrangement',
  posted: 'listed',
};

/** One reason as a line: the filter, the value, and the posting's own words in quotes. */
export function describeReason(reason: ShortlistReason): string {
  const via = reason.tag === 'years' ? ' (from years)' : '';
  const quote = reason.quote === null ? '' : `, "${reason.quote}"`;
  return `${FILTER_NAMES[reason.filter]}: ${reason.value}${via}${quote}`;
}

/** The fields the posting does not state; they never hide a job. */
export function describeNotStated(fields: ShortlistField[]): string {
  return fields.length === 0 ? '' : `Not stated: ${fields.join(', ')}`;
}
