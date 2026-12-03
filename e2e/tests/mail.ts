import { readFileSync } from 'node:fs';

/**
 * The sign-in link from the api's log: in development and test the mail sender writes it there
 * (MAIL_SENDER=log; production refuses to start with it). Waits for it to appear.
 */
export async function linkFromApiLog(email: string): Promise<string> {
  const log = process.env.E2E_API_LOG;
  if (!log) throw new Error('E2E_API_LOG is not set; the global setup did not run');
  const pattern = new RegExp(
    `Sign-in link for ${email.replace(/[.+]/g, '\\$&')}, valid until \\S+: (http\\S+#token=[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+)`,
  );
  for (let i = 0; i < 50; i++) {
    const match = pattern.exec(readFileSync(log, 'utf8'));
    if (match) return match[1]!;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no sign-in link for ${email} in ${log}`);
}

export function webUrl(): string {
  const url = process.env.E2E_WEB_URL;
  if (!url) throw new Error('E2E_WEB_URL is not set; the global setup did not run');
  return url;
}
