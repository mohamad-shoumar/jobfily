/** Port: sends the sign-in email. Adapters: `log` (development) and Resend (production). */
export interface MailSender {
  /** Throws MailSendError when the email could not be handed to the mail service. */
  sendSignInLink(to: string, link: string, expiresAt: Date): Promise<void>;
}

/**
 * The email was not sent. Its message is fixed: it never holds the address, the link or the mail
 * service's own words, so nothing of them reaches a log or an answer.
 */
export class MailSendError extends Error {
  constructor() {
    super('the sign-in email could not be sent');
    this.name = 'MailSendError';
  }
}
