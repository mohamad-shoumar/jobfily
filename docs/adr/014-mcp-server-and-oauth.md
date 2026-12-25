# ADR 014: The MCP server and its OAuth

**Status:** accepted, 2026-12-03; updated 2026-12-04 (the production web server, ADR 015); updated 2026-12-06 (a limit on `/oauth/authorize`; expired rows deleted daily; expired connections shown as expired); updated 2026-12-11 (the extension's own resource and scope, ADR 018; scopes and tools for the tracker, a job's form, the CV and the work history)

**Context:** users work with Joblify from their own Claude or ChatGPT (ADR 012), so Joblify is a remote MCP server, and adding it to an assistant must be one sign-in with the existing account (ADR 009). The assistant is someone else's software acting for the user, so it must get only what the user agreed to, for as long as the user wants, and never another user's data (data rule 7, eval 13).

**Decision:** Joblify is both the OAuth authorization server and the MCP resource server, built on the existing accounts and sessions. The code is the `mcp` module (`apps/api/src/modules/mcp/`), in the api process only; the worker never loads it (a test follows the worker's imports).

## Which specification

- **Authorization:** the MCP authorization specification, revision **2026-07-28** (the latest): OAuth 2.1 with PKCE, Protected Resource Metadata (RFC 9728), Authorization Server Metadata (RFC 8414), resource indicators (RFC 8707), the `iss` parameter (RFC 9207), client ID metadata documents (preferred) and dynamic client registration (RFC 7591, deprecated in 2026-07-28 but kept for clients that need it).
- **Transport:** Streamable HTTP as in revision **2025-11-25**, through the official TypeScript SDK (`@modelcontextprotocol/sdk` 1.32.2, the v1 line). Revision 2026-07-28 changed the transport (no `initialize`, no sessions, per-request metadata); the v1 SDK does not implement it, and its v2 packages (`@modelcontextprotocol/server`, `/client`) are separate packages this project has not added. A 2026-07-28 client that also speaks the older revisions (dual-era) sends a modern request first, gets a 400 whose body is not a modern error, and falls back to `initialize`; a test pins that answer. A client that speaks only 2026-07-28 cannot connect yet.

## The URLs

The api is reached under the app's `/api` path (the web server's proxy, `apps/web/vite.config.ts`), so everything comes from `PUBLIC_BASE_URL`, and no new setting is needed:

| What                                           | URL                                                              |
| ---------------------------------------------- | ---------------------------------------------------------------- |
| MCP endpoint, the resource                     | `<origin>/api/mcp`                                               |
| The extension's routes, the other resource     | `<origin>/api/autofill` (ADR 018)                                |
| Protected resource metadata                    | `<origin>/.well-known/oauth-protected-resource/api/mcp`          |
| Issuer, and its metadata                       | `<origin>`, `<origin>/.well-known/oauth-authorization-server`    |
| Authorization, token, registration, revocation | `<origin>/api/oauth/authorize`, `/token`, `/register`, `/revoke` |
| Consent page (web app)                         | `<origin>/oauth/consent`                                         |

The web server must route the two `/.well-known/oauth-*` paths to the api as they are, next to `/api`; in production that is `deploy/Caddyfile` (ADR 015). The issuer has no path, so clients find its metadata at the origin's root (RFC 8414 section 3.1) without depending on OpenID Connect discovery.

## Client registration

- **Client ID metadata documents** (what the 2026-07-28 revision prefers): a `client_id` that is an https URL with a path is fetched, checked (its `client_id` equals the URL exactly, it names the client and its redirect URIs, it holds no secret, and it can use the token endpoint as a public client) and kept for its `Cache-Control` max-age, between 5 minutes and a day. Any https URL can be a `client_id`, so each new one first deletes the copies no user connected that were due for a new read over a day ago. Claude and ChatGPT both use this when the metadata advertises `client_id_metadata_document_supported` and `none` among the token endpoint auth methods; the integration tests use Claude's real document (fetched 2026-12-03), and the unit tests also Claude Code's and ChatGPT's.
- **The fetch is guarded** (SSRF): https on the default port only; the name is resolved in the request's own lookup and refused if any address is private, loopback, link-local, shared, reserved, multicast or an IPv4 address in IPv6 form; no redirects; 5 seconds and 64 KB.
- **Dynamic client registration** (RFC 7591) at `/oauth/register`, for clients that do not use metadata documents (both Claude and ChatGPT fall back to it). Every client is registered as public (`token_endpoint_auth_method: none`); no client secret is ever issued. Limited to 20 registrations an hour per IP, and a registered client no user connected is deleted after 30 days.
- **Redirect URIs** are https, or http on a loopback address. A request's redirect URI must equal a registered one exactly, with one exception: a registered loopback URI matches on any port (RFC 8252 section 7.3), which native clients such as Claude Code need.

## The flow

1. `/api/mcp` without a token answers 401 with `WWW-Authenticate: Bearer resource_metadata="…", scope="…"`, naming the six scopes an assistant may have (below).
2. The client reads both metadata documents and registers (or names its metadata document).
3. `/oauth/authorize` checks the client and its redirect URI first; until both are trusted nothing goes to the redirect URI, and the browser lands on the consent page with a fixed reason (`?error=client` or `?error=redirect_uri`, never text from the request). Then: `response_type=code`, PKCE with S256 only, scopes an assistant may have (none named asks for all of them), and a `resource` that is this server's MCP endpoint (another is `invalid_target`; none binds the token to this server anyway). The one other resource, `<origin>/api/autofill`, is for the Joblify extension alone, with a scope no assistant can have (`modules/mcp/domain/access.ts`, ADR 018). Those errors go back to the client with its `state` and `iss`.
4. The accepted request is kept for 10 minutes by the SHA-256 of its id, and the browser goes to the web app's consent page. Signed out, the page asks to sign in first and comes back afterwards (an email link opens a new page, so the page is remembered in localStorage for those 10 minutes; only a consent page of this site, or one of the web app's own signed-in pages from a fixed list, is ever returned to, `apps/web/src/identity/return-to.ts`).
5. The consent page names the client, and how sure Joblify is of that name (a metadata document's domain, or "a name the app gave itself"), the host the browser goes back to, each scope in plain words, and a warning when the client's only redirect URIs are this computer. Allow and Deny need the session and the app's `Origin` (SessionGuard). Inside another site's frame the page offers no Allow, and in production the browser does not frame it at all: Caddy sends `Content-Security-Policy: frame-ancestors 'none'` with every page (ADR 015; the deploy smoke test checks it in Chrome).
6. Approving makes a code bound to the user, client, redirect URI, PKCE challenge, scopes and resource, for one minute; the client gets `code`, `state` and `iss`. Denying sends `access_denied`.
7. `/oauth/token` (form-encoded, `Cache-Control: no-store`) trades the code: same client, same redirect URI, the PKCE verifier, the same resource. The code is single use; a second use revokes the connection the first one made (OAuth 2.1 section 4.1.3).

## Tokens

- **Opaque**, with a prefix per kind (`jfa_` access, `jfr_` refresh, `jfc_` code, `jfq_` consent request, `jfm_` registered client id) so a leaked one is easy to recognise and a value of one kind is never looked up as another. Only SHA-256 hashes are stored; the database refuses any other length.
- **A connection** (`mcp_grants`) is one user's approval of one client: its scopes, its resource, and the family of tokens issued under it. Revoking it ends every token at once.
- **Access tokens** live one hour. `/api/mcp` accepts one only while unexpired, its connection live, and issued for this server's resource; a token issued under another `PUBLIC_BASE_URL` is refused (RFC 8707).
- **Refresh tokens** live 30 days and rotate: each is used once and the answer carries a new one. A used one coming back (or two refreshes racing for one) revokes the whole connection. Used refresh tokens are kept until they expire, for that check.
- **Revocation:** `/oauth/revoke` (RFC 7009) revokes the token's connection when it was issued to the client that asks; the account page lists the user's connected assistants and disconnects one (`GET`, `DELETE /me/connections/:id`; another user's is 404); "Log out everywhere" (`POST /auth/logout-everywhere`) revokes every session and every connection, and deletes codes approved but not yet traded; deleting the account deletes the codes, connections and tokens (on delete cascade).
- **An expired connection** is one none of whose tokens can be used any more: every access token and every refresh token not yet used is past its expiry (its last refresh token is past its 30 days), or the daily clean-up has deleted them. It is not revoked, so it stays a connection, and the account page lists it as expired ("add Joblify in the assistant again"), with Disconnect, rather than as connected or not at all: leaving it out would hide a row the user can still remove, and the assistant itself must sign in again either way. A used refresh token does not make a connection live, since it can only revoke it. `GET /me/connections` gives `expired` for each, at the api's clock.

## The tools

Thirteen, each calling the use case the web app or the extension uses, with the token's user; no tool takes a user id. Input schemas are zod; descriptions are written for an assistant, and the server's instructions give two short flows: the work history from the CV, and draft answers before Autofill.

| Scope                | Tools                                                                                                                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shortlist:read`     | `search_jobs` (saved filters, overrides for this call only, hidden jobs left out, paged, each row with its reasons), `get_job` (tags with the ad's words, the link, the ad's text), `get_filters` |
| `shortlist:write`    | `set_filters`, `hide_job`, `unhide_job`                                                                                                                                                           |
| `applications:read`  | `list_applications` (the tracker: stage, dates, link, how the last Autofill went), `get_form_questions` (what a job's form asks, with the answers kept for that job)                              |
| `applications:write` | `move_application` (saves a job, or moves its card), `save_job_answers` (draft answers for one job's form, which Autofill fills in)                                                               |
| `profile:read`       | `get_cv_text`, `get_work_history`                                                                                                                                                                 |
| `profile:write`      | `save_work_history` (replaces the whole list)                                                                                                                                                     |

- **Scopes:** each tool needs exactly one. The protected resource metadata lists these six, never the extension's `autofill`. A connection made before a scope existed does not have it: the account page says so, and the user connects again. A call that needs a scope the token lacks is 403 with `error="insufficient_scope"`.
- **The same answer twice.** A result is sent as structured content and as the same JSON in text, because some assistants show their model only the one and some only the other (Claude Code 2.1 drops the text when both are there). So a warning or a hint is a field of the result, never a sentence beside it. Empty fields are left out, and what can be long is capped (`domain/untrusted-text.ts`): a form's questions at 48,000 characters in all, one question's options at 6,000; a longer list of options is left to the user.
- **The user decides.** Only the user's word makes a job `applied` (kept as learned from the `assistant`). Nothing submits a form. A draft goes into the form only when the user runs Autofill, who then reviews it and submits.
- **Facts only.** The descriptions say what an assistant may write: what the CV, the work history or the user says. Motives and preferences are asked for, not guessed. Pay, visas, the right to work, nationality, criminal record and consents need the user's own answer. A question about the person (gender, ethnicity, disability, age and the like) is marked `leaveToUser` by code (`modules/autofill/domain/personal-question.ts`). Beyond that mark these are instructions to a model, not checks: the server keeps the draft it is given, and the user's review is what stands between it and the employer.
- **The work history is never overwritten unread.** `save_work_history` takes the `updatedAt` that `get_work_history` gave, and refuses when the list has changed since. A date with a year and no month is left blank, because forms ask for a month, and the result names it so the assistant can ask.
- **No `search`/`fetch` pair.** ChatGPT asks for read-only `search(query)` and `fetch(id)` tools only for deep research and company knowledge; its apps and connectors do not need them. Joblify's search is by filters, not free text, so a `search` that ignored its query would mislead; they can be added as thin wrappers if those uses are wanted.

## Limits and logs

- 120 messages a minute per connection (counted per grant in Postgres, so rotating tokens does not reset it; each message of a JSON-RPC batch counts, so a batch is no way around it): then 429 with `Retry-After`. A batch holds at most 10 messages (400 past that), because they all run at once.
- `get_cv_text` reads one PDF at a time for the whole api, and takes it from the database only when its turn comes. A user's calls share one read, and with five users in line the next is told to try again.
- 20 authorization requests (`GET /oauth/authorize`) a minute per client IP (Express's `req.ip`, behind `TRUST_PROXY_HOPS` as for sign-in; counted in `mcp_rate_limits` under `authorize` by the IP's SHA-256, migration 0012). It is counted before the client is resolved, so a refused request (429 with `Retry-After`) fetches no metadata document and keeps no request. Why 20: connecting an assistant is one request, two or three when the user tries again or connects Claude and ChatGPT one after the other, so 20 leaves room for several people behind one address; and it holds one address to 20 outbound metadata fetches a minute. The window is a minute, not registration's hour, because a request kept for the consent page lives 10 minutes, where a registered client lives 30 days.
- A request whose `Origin` is not the app's is 403 (DNS rebinding); servers such as Claude's and ChatGPT's send none.
- Stateless: a server is built per request; `GET` and `DELETE` on `/api/mcp` are 405.
- Every tool call is logged as `mcp tool call {"user","client","tool","ms","outcome"}`, never its arguments or what it returned: `ok` or `error` from the tool, `error` too for a call the SDK refused before any tool ran (arguments the schema refuses, a name that is no tool, logged as `unknown`), and `refused` for one the scope check or the rate limit stopped.

## Data

Migration 0010 (its scope lists widened by 0020): `mcp_clients`, `mcp_authorization_requests`, `mcp_authorization_codes`, `mcp_grants`, `mcp_tokens`, `mcp_rate_limits` ([data-model.md](../data-model.md)). Connections and codes are per-user tables in `USER_SCOPED_TABLES`, and the deletion test makes a connection and an untraded code for the user before it deletes. The authorization store finds who holds a code or token by its hash before any user id is known, so, like identity's sign-in store, it runs on the plain database handle: the second documented exception to data rule 7. The user's own reads and changes (the account's list, disconnecting, logging out everywhere) go through `userScoped`.

## Rejected

- **A JWT access token.** It cannot be revoked before it expires without a lookup anyway, and an opaque token with a hash lookup is one indexed read.
- **The SDK's own authorization server router** (`mcpAuthRouter`): it brings Express middleware, an in-memory rate limiter and its own storage shape; the rules here (consent with our session, hashes only, rotation with reuse detection, per-user scoping) are a few hundred lines of our own code, tested like the sign-in.
- **Confidential clients and client secrets:** Claude's and ChatGPT's flows work as public clients with PKCE, and a secret would be one more thing to store and leak. ChatGPT's `private_key_jwt` is not offered.
- **`offline_access`:** refresh tokens are always issued with the code; listing the scope would only make some clients ask for it.
- **The issuer under `/api`:** clients would look for its metadata at `<origin>/.well-known/oauth-authorization-server/api`, which the web server does not send to the api, or fall back to OpenID Connect discovery, which this server is not.
- **CORS:** no browser-based MCP client is supported; the assistants call from their servers.

## Not settled

- **The 2026-07-28 transport,** for clients that speak only it: needs the SDK's v2 server package or our own implementation of the new transport.
- **Eval 11** (scripted tasks in real Claude and ChatGPT) needs a public https deployment. The images, Caddy routing and compose file exist and are tested locally (ADR 015); what remains is a server and domain (sign-in emails go through Resend, ADR 009), and, for ChatGPT's Free, Plus and Pro plans, OpenAI's app review (ADR 012).
- **Claude Code's loopback redirect** matches on any port; the rest is exact. Whether to also accept a registered loopback URI with a fixed port only on that port is open.
- **Strict reuse detection** revokes a connection when two refreshes race; if an assistant is found to refresh in parallel, a short grace period could be added.
- **Outbound fetches:** every new metadata document URL costs one guarded fetch, now at most 20 a minute per client IP (above); someone with many addresses can still make more.

## Expired rows

A daily worker job (04:30 UTC, `platform.expired-rows`) deletes what has stopped being of use, a batch per statement, and logs the count per table: consent requests and codes a day past expiry; rate-limit windows over a day old; a connection's tokens once its newest token expired over a day ago (until then every token stays, a used refresh token included, since its reuse revokes the connection); a revoked connection 30 days after it was revoked, with its tokens, so its reason can be read for a month; and clients no connection holds, by the rule a new client already applies (registered 30 days ago, or a metadata document due for a new read over a day ago). It runs in the worker, which never loads this module, so it names the tables itself (`modules/platform/infrastructure/kysely-expired-rows.ts`).

**Measured by:** evals 11 and 13 (`docs/evals.md`); the integration tests in `modules/mcp/` and the deletion test in `modules/identity/interface/sign-in.int.spec.ts`; the e2e test `e2e/tests/mcp-consent.spec.ts`.
