# ADR 009: Sign-in

**Status:** accepted, 2026-11-29; updated 2026-12-03 (no extension); updated 2026-12-03 (how the web sign-in is built); updated 2026-12-03 (the deletion test needs a row in every per-user table); updated 2026-12-03 (the MCP server's OAuth is built, ADR 014; log out everywhere); updated 2026-12-06 (Resend sends the links; expired rows are deleted daily)

**Decision:** users sign in to the web app with Google or with email. The MCP server uses OAuth with the same accounts, so adding Joblify to Claude or ChatGPT is one sign-in, and it works in claude.ai and ChatGPT, not only in local clients. How that OAuth is built is ADR 014: its consent page needs this sign-in's session.

**Consequences:** the MCP server is a first-class way in (ADR 012), so its OAuth flow, token storage and per-user isolation are tested like the web app's (data rule 7).

## How the web sign-in works

The code is the `identity` module (`apps/api/src/modules/identity/`); the tables are in [data-model.md](../data-model.md).

**No passwords.** Joblify stores no password and no password hash, so there is none to leak, reset or brute-force.

**Email: a magic link.**

- `POST /auth/email/start {email}` sends a link to `PUBLIC_BASE_URL/sign-in/email#token=...`. It works once, for 15 minutes (the database refuses a longer one).
- The link signs in, or signs up an address that has no account yet. So the answer is the same 202 for every address, and nothing tells whether an account exists.
- The token is `selector.verifier`. The row is looked up by the selector, which grants nothing on its own, and the verifier is compared in constant time with its stored SHA-256. Only the hash is stored.
- The token rides in the URL fragment, which no server receives: it never lands in an access log or a Referer header.
- The web page then posts it (`POST /auth/email/verify`). A mail scanner that fetches the link therefore signs no one in and does not use the link up.
- It is marked used in one conditional `update`, so two uses at once cannot both win.
- Rate limits, kept in Postgres so they hold across api instances: 5 links per address and 30 per IP in each fixed 15-minute window, counted by one atomic upsert per key.
  - The keys are SHA-256s of the address and the IP, never the values.
  - The IP limit is checked first, and an IP over its limit does not use up the limit of the addresses it tries.
  - Over a limit: 429 with `Retry-After`.
  - Someone with many IPs can still use up one address's 5 links in a window. That person still has Google sign-in.
- The `MailSender` port has two adapters, chosen by `MAIL_SENDER`:
  - `log` writes the link to the api log, outside production only (the default there).
  - `resend` sends it through Resend's HTTP API (`POST https://api.resend.com/emails`, the key `RESEND_API_KEY` as a bearer token, from `MAIL_FROM`), with Node's `fetch` through identity's own HTTP client: only Resend's host, no redirect followed (the key is never sent on), 10 s, 256 KB. No SDK.
  - In production the api refuses to start unless `MAIL_SENDER=resend` with `RESEND_API_KEY` and `MAIL_FROM`, naming whichever is missing (never a value).
- The email (`domain/sign-in-email.ts`) has a plain-text body and a simple HTML body: the link, that it works once for 15 minutes and until when (UTC), and "if you didn't ask for this, ignore this email". No images, no tracking; Resend's click and open tracking stay off for the domain (`docs/deploy.md`), since click tracking would send the link, fragment and all, through Resend.
- The log says `sign-in email sent to a mailbox at <domain>, resend id <id>`: never the link, the key or the full address.
- A send Resend refuses (non-2xx) or does not answer in time is logged with the status only, and `POST /auth/email/start` answers `502 {"error":"send_failed"}`; Resend's own text never reaches the log or the browser. The link already stored expires unused.
- Tests run Resend's side as a local HTTP server that checks the request (the key header, from, to, subject, both bodies, the link) and plays the failures; no test calls Resend.

**Google: OpenID Connect, authorization code flow with PKCE.**

- `GET /auth/google/start` makes a fresh `state`, `nonce` and PKCE verifier (S256) and stores them server-side for 10 minutes (the state only as a hash).
  - The state also goes into a short-lived httpOnly, SameSite=Lax cookie.
  - The callback (`GET /auth/google/callback`) requires the state in Google's redirect to equal that cookie. A sign-in someone else started can then not be finished in your browser (login CSRF).
  - The stored attempt is deleted as it is read, so each works once.
- The code is traded server-side, with the client secret and the PKCE verifier.
- The ID token is verified by our own code (`domain/id-token.ts`), with `crypto` only:
  - RS256 only, never `none` or an HMAC that could be keyed with the public key;
  - signed by the key its `kid` names in Google's JWKS;
  - `iss`, `aud` (and `azp` when there are several audiences), `exp` and `iat` within a minute of skew;
  - the stored `nonce`;
  - `email_verified` must be `true`.
- The JWKS is cached as long as Google's `Cache-Control` says (between a minute and a day), and fetched again when a token names a key the cache does not hold (key rotation).
- Identity has its own HTTP client, separate from the catalog's. It asks only `oauth2.googleapis.com` and `www.googleapis.com`, never follows a redirect, times out after 10 s and reads at most 256 KB.
- The integration tests run against a local OpenID Connect server with its own keys, never Google.
- Settings: `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, both or neither. With neither, Google sign-in is off and its routes are not mounted.

**Expired rows.** Expired links and Google attempts, and rate-limit windows over a day old, are deleted as new ones are written; sessions that can never sign in again, when their user signs in. A daily worker job (04:30 UTC) also deletes, a day past their expiry, links, attempts, windows and sessions (expired or revoked) that nothing else would, such as a user who never comes back (data rule 3; `modules/platform/domain/expired-rows.ts`).

**Accounts.**

- An account is one email address, trimmed and lower case.
- `user_identities` records how a user signs in: Google by its `sub`, email by the address.
- A Google subject seen before keeps its user, even if its email changes.
- A new Google subject whose verified email already has an account joins that account. Both ways prove control of the address, so they are one person.
- Two first sign-ins of one address at once make one user, because of the unique email.

**Sessions: a cookie, not a token in the page.**

- A random 32-byte token in an httpOnly, SameSite=Lax cookie, `Path=/`.
- Over https the cookie is Secure and named `__Host-jobfily_session`, so no subdomain can set or shadow it.
- Plain http is allowed only for `PUBLIC_BASE_URL` on localhost outside production. There the cookie is `jobfily_session`, without Secure.
- The database keeps only the token's SHA-256. A session is found by that hash; the attacker controls the token, not its hash, so the lookup leaks nothing useful through timing.
- A session ends after 14 days unused (sliding), and 30 days after sign-in at the latest (the database refuses a longer cap).
- The row is written at most once an hour, not on every request (data rule 3).
- Logout revokes the session. "Log out everywhere" (`POST /auth/logout-everywhere`) revokes all the user's sessions and every assistant they connected over MCP (ADR 014).
- An expired or revoked session gets 401, and its cookie is cleared.
- A new sign-in deletes the user's sessions that can never sign in again.

**CSRF.**

- SameSite=Lax keeps the session cookie off cross-site POST, PUT, PATCH and DELETE requests.
- On top of that, every state-changing request that uses the session (through `SessionGuard`), and the email routes that change state without one (`OriginGuard`), must carry an `Origin` header equal to `PUBLIC_BASE_URL`'s origin. Any other value, or none, gets 403.
- Browsers always send `Origin` on such requests. The MCP server's bearer-token routes do not use the cookie and so do not need this check (ADR 014); `/mcp` refuses a browser `Origin` other than the app's all the same.
- The Google callback is a GET, guarded by the state cookie instead.

**One user's data stays theirs (data rule 7, eval 13).**

- Per-user repositories take `userId` first and run every query through `userScoped(db)` (`apps/api/src/database/user-scope.ts`).
- `userScoped(db)` is a Kysely plugin. It refuses, before the query is sent, any query on a per-user table that does not filter on that table's user column with `=` and a value, joined to the rest of the where by AND. Under an OR does not count.
- It also refuses a raw query, an insert with no user, and an update that would move rows to another user.
- An integration test keeps its table list equal to the tables that have a `user_id` column.
- The sign-in store is an exception: it finds who a user is (by link, Google subject or session token), so it cannot filter on an id it does not have yet. The MCP authorization store, which finds who holds a code or token by its hash, is the other (ADR 014).
- A row that is another user's answers 404, exactly like one that does not exist, never 403.

**Account deletion.**

- `DELETE /me` deletes the user. Identities and sessions go with it (on delete cascade), and so do the rows keyed by the email: unused links, which could otherwise sign the address up again, and its rate-limit windows.
- The test searches every column of every table in the catalog, so a table added later is searched too: the user's id, the email, and the email's SHA-256.
- Before it deletes, the test checks that every per-user table (`USER_SCOPED_TABLES`, kept equal to the tables with a `user_id` column) holds a row of that user, so a table added later cannot pass by being empty. Saved filters and hidden jobs (migration 0009), and MCP connections and codes (migration 0010, made through the OAuth routes) are covered this way.

**Client IP.**

- The per-IP limit uses Express's `req.ip`. An IPv6 client is counted by its /64 (`src/shared/client-address.ts`), the block one connection gets, or it could take a new address for every request; the MCP limits per IP count the same way.
- With `TRUST_PROXY_HOPS=0` (the default), `X-Forwarded-For` is ignored, so a client cannot pick its own IP.
- Behind a reverse proxy, set it to the number of proxies. Otherwise every request counts as the proxy's IP.

**Rejected:**

- Passwords: they need storage, resets and breach handling.
- A session token in `localStorage` with an `Authorization` header: any script on the page could read it.
- A signed state cookie: it needs a new secret to manage. The state is stored server-side instead, with the cookie holding only the random state.
- An OIDC or session library: Node's `crypto` and `fetch` cover RS256, JWK import and the HTTP calls, and no dependency was added.
