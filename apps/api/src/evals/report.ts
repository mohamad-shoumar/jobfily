import type { Metric } from './score-metric.js';

/** Plain-text table of an eval's numbers: value, target, verdict and the counts behind it. */
function value(m: Metric): string {
  if (m.total === 0) return '-';
  const number = ((m.hits * 100) / m.total).toFixed(1);
  return m.unit === '%' ? `${number}%` : `${number} ${m.unit}`;
}

function target(m: Metric): string {
  if (m.target === null) return '-';
  return m.unit === '%'
    ? `${m.target.op} ${m.target.percent}%`
    : `${m.target.op} ${m.target.percent} ${m.unit}`;
}

function detail(m: Metric): string {
  const counts = `${m.hits}/${m.total}`;
  return m.note === null ? counts : `${counts}, ${m.note}`;
}

export function renderTable(metrics: Metric[]): string {
  const rows = [
    ['metric', 'value', 'target', 'result', 'counts'],
    ...metrics.map((m) => [m.name, value(m), target(m), m.status, detail(m)]),
  ];
  const widths = rows[0]!.map((_, col) => Math.max(...rows.map((row) => row[col]!.length)));
  return rows
    .map((row) =>
      row
        .map((cell, col) => (col === row.length - 1 ? cell : cell.padEnd(widths[col]!)))
        .join('  '),
    )
    .join('\n');
}
