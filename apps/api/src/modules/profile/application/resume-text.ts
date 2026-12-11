import { type ResumeText, resumeText } from '../domain/resume-text.js';
import type { PdfTextReader } from './ports/pdf-text-reader.js';
import type { ResumeStore } from './ports/resumes.js';

/**
 * The text of the user's stored CV, for their own assistant (an MCP tool; there is no web route). It
 * is read from the PDF each time and never stored. The text is the user's document: data, never
 * instructions. 'none' with no CV; 'scanned' when its pages hold no text, only pictures; 'unreadable'
 * when the PDF is broken, needs a password or runs into a limit.
 */
export class GetResumeText {
  constructor(
    private readonly resumes: Pick<ResumeStore, 'file'>,
    private readonly reader: PdfTextReader,
  ) {}

  async execute(
    userId: string,
  ): Promise<({ kind: 'text' } & ResumeText) | 'none' | 'scanned' | 'unreadable'> {
    const file = await this.resumes.file(userId);
    if (!file) return 'none';
    const read = await this.reader.read(file.content);
    if (!read) return 'unreadable';
    const text = resumeText(read);
    return text === 'scanned' ? text : { kind: 'text', ...text };
  }
}
