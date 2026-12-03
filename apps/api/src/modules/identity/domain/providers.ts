/** How a user can sign in (ADR 009). The CHECK list on user_identities.provider equals this list. */
export const SIGN_IN_PROVIDERS = ['google', 'email'] as const;
export type SignInProvider = (typeof SIGN_IN_PROVIDERS)[number];

/** What a sign-in rate limit counts by. The CHECK list on sign_in_rate_limits.scope equals this list. */
export const RATE_LIMIT_SCOPES = ['email', 'ip'] as const;
export type RateLimitScope = (typeof RATE_LIMIT_SCOPES)[number];
