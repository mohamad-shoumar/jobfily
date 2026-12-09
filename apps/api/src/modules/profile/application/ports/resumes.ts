/** The stored CV's details, without its bytes. */
export interface ResumeInfo {
  fileName: string;
  sizeBytes: number;
  uploadedAt: Date;
}

/** The stored CV with its bytes: always a PDF. */
export interface ResumeFile extends ResumeInfo {
  sha256: Buffer;
  content: Buffer;
}

/** Port, per user (data rule 7): every method takes the user's id first and touches only their row. */
export interface ResumeStore {
  /** The CV's details; its bytes are not read. */
  info(userId: string): Promise<ResumeInfo | null>;
  file(userId: string): Promise<ResumeFile | null>;
  /** Saves the user's one CV, replacing any before. */
  save(userId: string, file: ResumeFile): Promise<ResumeInfo>;
  delete(userId: string): Promise<void>;
}
