/** Injection tokens and the settings the identity routes share. */
export const SIGN_IN_STORE = Symbol('SIGN_IN_STORE');
export const MAIL_SENDER = Symbol('MAIL_SENDER');
export const OIDC_PROVIDER = Symbol('OIDC_PROVIDER');
export const IDENTITY_SETTINGS = Symbol('IDENTITY_SETTINGS');

export interface IdentitySettings {
  /** PUBLIC_BASE_URL's origin: every state-changing request must come from it. */
  appOrigin: string;
  secureCookies: boolean;
  sessionCookie: string;
  googleEnabled: boolean;
  /** The site owners' emails (OWNER_EMAILS): only they see the site stats. */
  owners: readonly string[];
}
