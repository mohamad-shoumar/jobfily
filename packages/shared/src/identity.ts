import { z } from 'zod';

/** GET /auth/options: which ways to sign in this server offers. */
export const AuthOptions = z.object({ google: z.boolean() });
export type AuthOptions = z.infer<typeof AuthOptions>;

/** POST /auth/email/start: send a sign-in link. Answered 202 alike for every address. */
export const EmailLinkRequest = z.object({ email: z.string() });
export type EmailLinkRequest = z.infer<typeof EmailLinkRequest>;

/** POST /auth/email/verify: the token from the link's fragment. */
export const EmailLinkVerify = z.object({ token: z.string() });
export type EmailLinkVerify = z.infer<typeof EmailLinkVerify>;

/** GET /me, the answer to a sign-in, and GET /autofill/account for the extension. */
export const MeResponse = z.object({
  email: z.string(),
  /** Present, and true, for a site owner only (OWNER_EMAILS): the app then links the stats page. */
  owner: z.literal(true).optional(),
});
export type MeResponse = z.infer<typeof MeResponse>;

/** GET /me/sessions: the signed-in user's live sessions. */
export const SessionsResponse = z.object({
  sessions: z.array(
    z.object({
      id: z.string(),
      createdAt: z.string(),
      lastSeenAt: z.string(),
      expiresAt: z.string(),
      current: z.boolean(),
    }),
  ),
});
export type SessionsResponse = z.infer<typeof SessionsResponse>;

/** Every identity error answer: a short code, never a detail that helps an attacker. */
export const ErrorResponse = z.object({ error: z.string() });
export type ErrorResponse = z.infer<typeof ErrorResponse>;
