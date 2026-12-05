import { Logger } from '@nestjs/common';
import { MailSendError, type MailSender } from '../application/ports/mail-sender.js';
import { signInEmail } from '../domain/sign-in-email.js';
import { IdentityHttpClient } from './identity-http-client.js';

/** Resend's send endpoint (https://resend.com/docs/api-reference/emails/send-email). */
export const RESEND_EMAILS_URL = 'https://api.resend.com/emails';

export interface ResendOptions {
  /** RESEND_API_KEY: sent as a bearer token, never logged. */
  apiKey: string;
  /** MAIL_FROM, e.g. "Jobfily <sign-in@jobfily.example>", on a domain verified in Resend. */
  from: string;
  /** How long a link works, said in the email. */
  validMinutes: number;
  /** Resend's endpoint; a test points it at a stand-in on this machine. */
  endpoint?: string;
  /** One send's time limit. */
  timeoutMs?: number;
  logger?: { log(line: string): void; warn(line: string): void };
}

/** "a mailbox at example.com": enough to tell sends apart in a log, without the address. */
const mailbox = (to: string) => `a mailbox at ${to.slice(to.lastIndexOf('@') + 1)}`;

/**
 * Sends sign-in links through Resend's HTTP API (ADR 009), with Node's fetch through identity's
 * guarded client: only Resend's host, no redirect followed (the key is never sent on), 10 s, 256 KB.
 * Logs the outcome and Resend's message id, never the link, the key or the address. A refused or
 * timed-out send throws MailSendError, which carries none of Resend's text.
 */
export class ResendMailSender implements MailSender {
  private readonly http: IdentityHttpClient;
  private readonly endpoint: string;
  private readonly logger: { log(line: string): void; warn(line: string): void };

  constructor(private readonly options: ResendOptions) {
    this.endpoint = options.endpoint ?? RESEND_EMAILS_URL;
    this.http = new IdentityHttpClient({
      allowedOrigins: [new URL(this.endpoint).origin],
      ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
    });
    this.logger = options.logger ?? new Logger('MailSender');
  }

  async sendSignInLink(to: string, link: string, expiresAt: Date): Promise<void> {
    const email = signInEmail({ link, expiresAt, validMinutes: this.options.validMinutes });
    let answer: unknown;
    try {
      answer = await this.http.postJson(
        this.endpoint,
        {
          from: this.options.from,
          to: [to],
          subject: email.subject,
          text: email.text,
          html: email.html,
        },
        { authorization: `Bearer ${this.options.apiKey}` },
      );
    } catch (error) {
      // The client's errors carry the endpoint and the status, never a body: no Resend text here.
      this.logger.warn(`sign-in email to ${mailbox(to)} not sent: ${(error as Error).message}`);
      throw new MailSendError();
    }
    // Only an id of the shape Resend gives is logged, so an odd answer cannot write into the log.
    const given = (answer as { id?: unknown } | null)?.id;
    const id =
      typeof given === 'string' && /^[A-Za-z0-9-]{1,100}$/.test(given) ? given : '(none given)';
    this.logger.log(`sign-in email sent to ${mailbox(to)}, resend id ${id}`);
  }
}
