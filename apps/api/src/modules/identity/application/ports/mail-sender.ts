/** Port: sends the sign-in email. Only a development adapter (it logs the link) exists today. */
export interface MailSender {
  sendSignInLink(to: string, link: string, expiresAt: Date): Promise<void>;
}
