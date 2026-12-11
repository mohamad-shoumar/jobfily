import type { PdfText } from '../../domain/resume-text.js';

/** Port: reads a PDF's text. Null when it cannot be read: broken, locked, or too costly to open. */
export interface PdfTextReader {
  read(pdf: Buffer): Promise<PdfText | null>;
}
