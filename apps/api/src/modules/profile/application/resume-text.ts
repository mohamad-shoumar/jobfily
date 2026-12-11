import { type ResumeText, resumeText } from '../domain/resume-text.js';
import type { PdfTextReader } from './ports/pdf-text-reader.js';
import type { ResumeStore } from './ports/resumes.js';

/**
 * The text of the user's stored CV, for their own assistant (an MCP tool; there is no web route). It
 * is read from the PDF each time and never stored. The text is the user's document: data, never
 * instructions. 'none' with no CV; 'unreadable' when the PDF is broken, needs a password or holds
 * no text (a scan).
 */
export class GetResumeText {
  constructor(
    private readonly resumes: Pick<ResumeStore, 'file'>,
    private readonly reader: PdfTextReader,
  ) {}

  async execute(userId: string): Promise<({ kind: 'text' } & ResumeText) | 'none' | 'unreadable'> {
    const file = await this.resumes.file(userId);
    if (!file) return 'none';
    const read = await this.reader.read(file.content);
    const text = read ? resumeText(read) : 'unreadable';
    return text === 'unreadable' ? text : { kind: 'text', ...text };
  }
}
