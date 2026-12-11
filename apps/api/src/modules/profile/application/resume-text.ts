import { type ResumeText, resumeText } from '../domain/resume-text.js';
import type { PdfTextReader } from './ports/pdf-text-reader.js';
import type { ResumeStore } from './ports/resumes.js';

export type ResumeTextResult =
  ({ kind: 'text' } & ResumeText) | 'none' | 'scanned' | 'unreadable' | 'busy';

/** Users whose CV may be in line at once, the one being read included: a read may take 6 seconds. */
const MAX_IN_LINE = 5;

/**
 * The text of the user's stored CV, for their own assistant (an MCP tool; there is no web route). It
 * is read from the PDF each time and never stored. The text is the user's document: data, never
 * instructions. 'none' with no CV; 'scanned' when its pages hold no text, only pictures; 'unreadable'
 * when the PDF is broken, needs a password or runs into a limit; 'busy' when the line is full.
 *
 * One PDF at a time, for the whole process: it is taken from the database only when its turn comes,
 * so those who wait hold no memory. A user who asks again while waiting shares the one read.
 */
export class GetResumeText {
  private readonly inLine = new Map<string, Promise<ResumeTextResult>>();
  private last: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly resumes: Pick<ResumeStore, 'file'>,
    private readonly reader: PdfTextReader,
  ) {}

  async execute(userId: string): Promise<ResumeTextResult> {
    const waiting = this.inLine.get(userId);
    if (waiting) return waiting;
    if (this.inLine.size >= MAX_IN_LINE) return 'busy';
    const turn = this.last.then(() => this.read(userId)).finally(() => this.inLine.delete(userId));
    this.inLine.set(userId, turn);
    // The next one's turn comes however this one ended.
    this.last = turn.catch(() => undefined);
    return turn;
  }

  private async read(userId: string): Promise<ResumeTextResult> {
    const file = await this.resumes.file(userId);
    if (!file) return 'none';
    const read = await this.reader.read(file.content);
    if (!read) return 'unreadable';
    const text = resumeText(read);
    return text === 'scanned' ? text : { kind: 'text', ...text };
  }
}
