/** PDFs made in a test: for a text no fixture has, or a shape a real one never has. */

/** A small PDF from its objects, numbered from 1; the first is the catalog. */
function pdf(objects: (string | Buffer)[]): Buffer {
  const parts = [Buffer.from('%PDF-1.7\n')];
  const offsets: number[] = [];
  const size = () => parts.reduce((n, p) => n + p.length, 0);
  for (const [i, object] of objects.entries()) {
    offsets.push(size());
    parts.push(Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(object), Buffer.from('\nendobj\n'));
  }
  const start = size();
  const rows = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  parts.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${rows}` +
        `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(parts);
}

export const stream = (data: Buffer, filter = '') =>
  Buffer.concat([
    Buffer.from(`<< /Length ${data.length} ${filter} >>\nstream\n`),
    data,
    Buffer.from('\nendstream'),
  ]);

/** A document of one page per content stream. */
export function pages(contents: Buffer[]): Buffer {
  const kid = (i: number) => 4 + 2 * i;
  return pdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${contents.length} /Kids [${contents.map((_, i) => `${kid(i)} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...contents.flatMap((content, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${kid(i) + 1} 0 R
        /Resources << /Font << /F1 3 0 R >> >> >>`,
      content,
    ]),
  ]);
}
/** A page of these lines. */
export const says = (text: string) =>
  stream(Buffer.from(`BT /F1 10 Tf 12 TL 40 750 Td ${text.replace(/.+/g, '($&) Tj T*')} ET`));
