import { Logger } from '@nestjs/common';
import type { MailSender } from '../application/ports/mail-sender.js';

/**
 * Development only: writes the sign-in link to the api log instead of sending an email. The config
 * refuses it in production (MAIL_SENDER), so a link, which signs anyone in, is never logged there.
 */
export class LogMailSender implements MailSender {
  private readonly logger = new Logger('MailSender');

  async sendSignInLink(to: string, link: string, expiresAt: Date): Promise<void> {
    this.logger.log(`Sign-in link for ${to}, valid until ${expiresAt.toISOString()}: ${link}`);
  }
}
