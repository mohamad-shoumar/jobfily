/**
 * One eval number and its verdict. Pure: no files, no printing (report.ts renders it).
 * Every number is a count over a count (`hits` of `total`), so the verdict is decided in whole numbers.
 */
export type Status = 'PASS' | 'FAIL' | 'NOT JUDGED' | 'REPORTED';
export type Unit = '%' | 'per 100 pairs';

export interface Target {
  op: '>=' | '<=';
  percent: number;
}

export interface Metric {
  name: string;
  hits: number;
  total: number;
  /** null for a number that is only reported: it has no target and never fails a run. */
  target: Target | null;
  unit: Unit;
  status: Status;
  note: string | null;
}

export const atLeast = (percent: number): Target => ({ op: '>=', percent });
export const atMost = (percent: number): Target => ({ op: '<=', percent });

/**
 * Judges `hits` of `total` against the target, comparing `hits * 100` with `percent * total` so 9 of 10
 * meets 90% exactly. A metric with nothing to count never passes: 0 of 0 would meet any "at most"
 * target, and an empty set must not look like a perfect one. A group smaller than `minItems` is shown
 * but NOT JUDGED (one miss in 3 is noise, not a rule); its items still count in the overall number.
 */
export function judge(
  name: string,
  hits: number,
  total: number,
  target: Target,
  options: { unit?: Unit; minItems?: number } = {},
): Metric {
  const { minItems } = options;
  let status: Status;
  let note: string | null = null;
  if (minItems !== undefined && total < minItems) {
    status = 'NOT JUDGED';
    note = `fewer than ${minItems} items`;
  } else if (total === 0) {
    status = 'FAIL';
    note = 'no items to score';
  } else {
    const met =
      target.op === '>='
        ? hits * 100 >= target.percent * total
        : hits * 100 <= target.percent * total;
    status = met ? 'PASS' : 'FAIL';
  }
  return { name, hits, total, target, unit: options.unit ?? '%', status, note };
}

/** A number shown for information only: no target, status REPORTED, so it can never fail a run. */
export function reported(name: string, hits: number, total: number): Metric {
  return { name, hits, total, target: null, unit: '%', status: 'REPORTED', note: null };
}

/** A run fails on any FAIL, and a run that scored nothing fails too. */
export function failed(metrics: Metric[]): boolean {
  return metrics.length === 0 || metrics.some((m) => m.status === 'FAIL');
}
