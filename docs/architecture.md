# Architecture

## The parts

```
Job boards: Greenhouse, Ashby, Lever, Workable
      │ daily fetch, polite pace                                            [worker]
      ▼
Fetcher ──► code tagger, in the fetch's transaction ──────► Postgres: postings, posting_tags
   │                                                                   ▲
   └─► queue: one AI-tag job per new or changed posting                │
         └─► AI tagger (Claude Haiku, under a daily spend cap): every  │
             tag quotes the posting and code checks each quote;        │
             written only while the posting is unchanged ──────────────┘
      attach to jobs, in the fetch's and the AI tagger's transaction ──► Postgres: jobs
                                                                                 ▲
Web app (React) ──► API (NestJS) ── shortlist = one query over the tags ─────────┤
      │              │              tracker, profile, work history, CV, answers  │
      │              │                                                           │
      │   User's Claude / ──► MCP server (OAuth) ── jobs, tracker, CV text, ─────┘
      │   ChatGPT (their own plan)                  a form's questions; saves answers for a job
      │ click on Autofill
      ▼
Extension (Chrome) ──► API /autofill: the user's answers, work history and CV
      │ opens the job's form in a tab, fills it, stops
      ▼
The job site's form: the user reads it, finishes it and presses Submit.

Planned: the assistant writes a tailored CV through the MCP server, and the
server's fact check (code) keeps only lines backed by the user's profile.
```

AI runs in three places (ADR 012): our low-cost model tags each job once for everyone; the user's own Claude or ChatGPT does the personal work through the MCP server; and, with Prepare, which is not built yet, the server's fact check decides what is kept, whichever model wrote it (ADR 010). Filling a form uses no model at all (ADR 018).

Catalog tagging runs in two steps. The fetch tags each new or changed posting with the code rules in its own transaction, so the fetch is fast and never waits on a model. In that same transaction it queues one AI-tag job per posting, keyed by posting and content hash, so the same content is never queued twice. The worker runs those jobs (`CATALOG_AI_TAGGER`, off by default) a few at a time, reserving each posting's share of the day's spend cap (`CATALOG_AI_DAILY_USD`) before calling the model. Over the cap, the posting keeps its code tags, the reason is stored, and the job waits for 00:00 UTC the next day. `pnpm ai-backfill` reads recent postings the model has not read in its own process, with no worker and no queue, under the same cap; `pnpm tag-render` runs it against a catalog deployed on Render (`src/deploy/`). What the model has read is known from `posting_tags` alone, so a run that is stopped or killed goes on where it was.

Each developer posting is attached to one job per opening (`application/attach-jobs.ts`) in the same transaction that wrote its tags: the fetch for new, changed and still unattached postings, and the AI tagger when it changes a posting's tags or verdict. Which job is decided by the pair rule (ADR 013) on each posting's stored print: one key (or one title in places the posting names as alternatives) and a re-post's text, or one company's requisition number. The job copies its tags and text from one lead posting, and closes when no posting keeps it open. Per-company advisory locks, taken in sorted order, let concurrent fetches of one company take turns. The rules are in [data-model.md](data-model.md); `pnpm attach-backlog` queues fetches for boards whose developer postings have no job yet, or were attached before the pair rule.

The shortlist (`GET /shortlist`, ADR 005) is one SQL query over the open jobs' tags, computed on each visit and never stored. Its rule lives in `modules/shortlist/domain/judge.ts` (`fits`, `explain`): role and level decide what is in, and only a stated tag that contradicts a filter drops a job. The SQL (`infrastructure/kysely-shortlist.ts`) applies that rule over the catalog, and an integration test checks the two agree. Rows are ranked by your skills the posting names, then rarer title words, then the newest listing, and paged by keyset; each carries its reasons with the posting's quoted words. The worker weighs the open titles' words daily at 12:00 UTC, 10 hours after the daily fetch starts, so they are read from a catalog the fetch has finished with. `GET /shortlist` is the public catalog search and never reads a session. Signed in, `GET /me/shortlist` reads the user's saved filters (`saved_filters`; a filter named in the query replaces the saved one for that request only) and leaves out the jobs they marked "not for me" (`hidden_jobs`): a `userScoped` repository reads their ids and the query leaves them out (`excludeJobIds`), so the raw shortlist SQL never touches a per-user table (data rule 7). After the first sign-in the web app's welcome steps ask for the field, the filters and the optional profile answers (`GET /me/filters` answers 404 until filters are saved, and the shortlist page sends you to `/welcome` until then), then show the shortlist.

Boards are loaded from a CSV list (`ats,slug,company`, with an optional fourth column `region`: `eu` for a Lever board hosted in the EU, read from `api.eu.lever.co`) by `boards import` (`modules/catalog/interface/boards.cli.ts`; `pnpm boards-import <file>` in development, the app image's `boards import -` in production, [deploy.md](deploy.md)): bad lines are refused with their numbers, the rest are added as `active`, and a board already stored is never changed. The daily fetch (02:00 UTC) queues one fetch per active board; the worker drains that queue, taking the next board as soon as one is done instead of waiting its polling interval (pg-boss's burst mode, `WorkOptions.drain`), at one request a second per job-site host.

The worker also deletes expired rows once a day (04:30 UTC, `modules/platform/application/delete-expired-rows.ts`): sign-in links and attempts, sessions, rate-limit windows, consent requests, codes, a connection's tokens once its newest has expired, revoked connections after 30 days, and unused clients, each a margin past its expiry, a batch per statement. It names the tables itself, so the worker still loads neither identity nor the MCP module. At 05:00 UTC it closes the tracker's Applied cards on which nothing has changed for 30 days (`modules/tracker/application/close-no-reply.ts`), a batch per statement.

One NestJS codebase runs as two processes: `api` serves HTTP and MCP, `worker` runs the queue (ADR 001). Both use one Postgres, which also holds the queue (ADR 003). Parts marked as planned in the README are not built yet.

## Code layout

`apps/api/src/modules/<context>/` has four layers. Dependencies point inward only, and CI enforces this (`eslint.config.js`, `src/architecture.spec.ts`).

| Layer             | Holds                                                                                     | May import                             |
| ----------------- | ----------------------------------------------------------------------------------------- | -------------------------------------- |
| `domain/`         | pure rules and types: tagger, dedup pair rule, job tags and lead posting, skill bits      | only `domain/` and `src/shared/`       |
| `application/`    | use cases, plus the **ports** (interfaces) they need                                      | `domain/`, `shared/`                   |
| `infrastructure/` | adapters that fill ports: Kysely repositories, pg-boss, board HTTP clients, LLM providers | `application/`, `domain/`, `database/` |
| `interface/`      | NestJS controllers, queue handlers, `*.module.ts` wiring                                  | everything                             |

- Domain and application code can't touch the network, the file system, `process`, or the wall clock. Time comes from a `Clock` port.
- A use case is a plain class that takes its ports in the constructor; the Nest module wires it with `useFactory`.
- Contexts: `platform` (health, queue, the daily clean-up of expired rows), `catalog` (boards, postings, jobs, tagger), `identity` (sign-in, sessions, the account), `shortlist` (the query over the catalog's tags, `GET /shortlist`, title-word weights; per user: saved filters, hidden jobs, `GET /me/shortlist`), `mcp` (the MCP server and its authorization server), `profile` (the field, with an optional request to be emailed when a field with no jobs yet opens, the answers application forms ask, the work history and the CV as a PDF, whose text is read in a process of its own: `/me/profile`, `/me/work-history`, `/me/resume`, ADR 016), `autofill` (the answers saved for application forms, for every job or for one: `/me/answers`, ADR 016; and what the Jobfily extension asks while it fills a form, with a bearer token of its own: the plan, the CV, how the fill goes, answers to keep, applied: `/autofill`, ADR 018), `places` (city search for the welcome steps' "Where do you live": `GET /places`, signed in; GeoNames cities with 15,000 people or more, CC BY 4.0, from a gzipped file in the repo, read on the first search and kept in memory), `tracker` (a card per job the user saved or applied to, its stage and dates: `/me/applications`, the daily closing of cards with no reply, and each job's stage on `GET /me/shortlist`), `stats` (the whole site's counts for its owners, `GET /owner/stats`, behind identity's `OwnerGuard`; counts only), and, planned, `prepare`.
- Per-user repositories take `userId` first and run on `userScoped(db)` (`src/database/user-scope.ts`), which refuses a query on a per-user table that does not filter on its user (data rule 7). Two stores find who a user is before there is an id to filter on, and run on the plain handle: identity's sign-in store and the MCP authorization store. Two daily jobs of the worker do too, and read no user's data: the clean-up of expired rows picks them only by their expiry, and the tracker's closing of cards with no reply only by their stage and date. The owner's site counts (`modules/stats/infrastructure/kysely-site-counts.ts`) read every user's rows to count them and return only numbers: they run on `acrossAllUsers` (`src/database/user-scope.ts`), the plain handle under a name a test keeps to that one file.

## Sign-in (`identity`)

Users sign in with an email link or with Google; there are no passwords (ADR 009).

```
Web: email field ─► POST /api/auth/email/start ─► MailSender: link to /sign-in/email#token=…
Web: /sign-in/email reads the fragment ─► POST /api/auth/email/verify ─► session cookie
Web: "Continue with Google" ─► GET /api/auth/google/start ─► Google ─► GET /api/auth/google/callback
                               (state cookie, nonce, PKCE)            (code traded server-side,
                                                                       ID token verified by our code)
Every request: session cookie ─► SessionGuard: Origin check on state changes, session hash lookup ─► user id
```

- `domain/`: email normalization, the sign-in email's text, secrets and their hashes, session lifetime, ID token verification (RS256 with Node's `crypto`), PKCE, the Origin check, rate-limit windows, cookie attributes.
- `application/`: the use cases (request and use an email link, start and finish Google sign-in, resolve, list and revoke sessions, get and delete the account). Their ports: `SignInStore`, the per-user `Accounts` and `Sessions`, `MailSender`, `OidcProvider`.
- `infrastructure/`:
  - Kysely stores;
  - the development `LogMailSender`, and `ResendMailSender`, which sends through Resend's HTTP API on identity's HTTP client (only Resend's host, no redirects);
  - `GoogleOidcProvider` with a cached key set, on identity's own `IdentityHttpClient`. It asks only Google's token and key hosts and is separate from the catalog's board client.
- `interface/`:
  - `AuthController` (`/auth/...`), `MeController` (`/me`, `/me/sessions`) and `GoogleController` (mounted only when Google is configured);
  - `SessionGuard`, `OriginGuard` and `OwnerGuard` (for the site owners' routes: anyone not in `OWNER_EMAILS`, signed in or out, gets the api's own 404 for a path it does not have). The module is global, so a controller in any context can use `@UseGuards(SessionGuard)` and `@SignedIn()` to get the user id;
  - `loadIdentityConfig`: `PUBLIC_BASE_URL`, `MAIL_SENDER` (`log` or `resend`), `RESEND_API_KEY`, `MAIL_FROM`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `OWNER_EMAILS` (who sees the site stats; `GET /me` then says `owner: true`).

The web app reaches the api through its own origin's `/api` path, so the session cookie is first-party. `PUBLIC_BASE_URL` is that origin. Email links and Google's redirect point there, and it is the only `Origin` a state-changing request may come from.

## The web app (`apps/web`)

React with no router or UI library. `src/routes.ts` maps each path to a page (`/`, `/shortlist`, `/tracker`, `/welcome`, `/hidden`, `/account`, `/profile`, `/privacy`, `/sign-in`, `/sign-in/email`, `/oauth/consent`, `/stats` (owners only: to anyone else it is the not-found page, title included, and it never sends them to sign in), anything else a not-found page) and its title; `src/navigation.tsx` moves between them with the History API, and asks before a page with unsaved changes is left. The web server sends every path that is not a file to `index.html`.

- **Session.** `App.tsx` asks `GET /me` once and shares the answer (`src/session.tsx`): signed in, signed out, or "could not ask", which never reads as signed out. A page that needs a session sends a signed-out visitor, or one whose session ends mid-use (any 401), to `/sign-in`, and back afterwards (`identity/return-to.ts`, a fixed list of pages).
- **Requests.** Every call goes through `src/http.ts`, which turns an answer into a kind (signed out, not found, refused, rate limited, unavailable for 5xx or no answer). `src/messages.ts` says each in the app's own words; no api text reaches the page.
- **States.** Pages that load data show loading, empty (the shortlist names the filters to loosen, `shortlist/format.ts`) and error states with Try again (`src/ui/`).
- **Phones.** Below the shortlist layout's breakpoint (64rem) a Filters button that says how many are set opens the filters in a drawer (`shortlist/Filters.tsx`); on wide screens CSS hides the button and the filters stand beside the list (`shortlist/Rail.tsx`).
- **Styling.** Plain CSS files bundled by Vite (`src/styles/`): design tokens as custom properties, light and dark by `prefers-color-scheme`, a system font stack. The CSP (`style-src 'self'`, ADR 015) allows no inline styles, so there are no `style` attributes.
- **Deploy facts** the privacy page and footer show (hosting, mail provider, contact, source code link) come from build-time values (`VITE_HOSTING`, `VITE_MAIL_PROVIDER`, `VITE_PRIVACY_CONTACT`, `VITE_SOURCE_CODE_URL`), read in `src/site.ts`; unset, the page says they are not filled in, the contact is a placeholder and no source code link is shown (`layout/SourceCodeLink.tsx`).

- **The extension.** The web app finds it by messaging its id (`src/extension/`): the Chrome Web Store copy's (`VITE_EXTENSION_STORE_ID`, when set) first, then the fixed id of a copy built from source, and talks only to the one that answered. The Autofill button, its state on the cards and the install dialog (an "Add to Chrome" link once `VITE_EXTENSION_STORE_URL` is set, and the build steps) are in `src/autofill/`.

## The extension (`apps/extension`)

A Chrome extension (Manifest V3) that fills a job's application form in the user's own browser and stops before Submit (ADR 018). It is built for one Jobfily address. How its code is laid out, its rules and how to add a job site: [its README](../apps/extension/README.md).

```
Web app: click on Autofill ─► message to the extension's id ─► service worker
Service worker ─► GET /api/autofill/jobs/:id (bearer, resource /api/autofill): the plan
               ─► opens the job's form in a new tab and puts content.js in it
content.js     ─► site adapter: what the form asks ─► answers: what the user saved, or nothing
               ─► site adapter: sets it, reads it back
               ─► bar in the page: N of M filled, what is left
Service worker ─► PUT /api/autofill/jobs/:id/run: state, counts, questions (no answers)
User           ─► finishes the page; presses Next (the next page is filled too) or Submit ─► thank-you page
Service worker ─► POST /api/autofill/jobs/:id/applied
```

Nothing is asked of a model, and nothing but the site's own page sends anything to the job site.

Application forms ask the same questions in many words. A shared table (`question_categories`, migration 0022) maps each question seen on a real form to one of the categories in `packages/shared/src/question-categories.ts`, each with its reuse rule: `profile` (answered from the profile), `reuse` (a saved answer may fill another wording of it, when it names no company) or `never`. `pnpm question-inventory` adds questions and `pnpm categorize-questions` categorises them offline, with the Claude Code CLI under the catalog's daily cap; eval 8 measures it. At fill time no model is asked: the plan carries the confident categories of the form's known questions and of the saved answers, and the extension uses a saved `reuse` answer for another wording only when both are confidently of one category and subject. `get_form_questions` gives the user's assistant the same categories and saved answers.

## The MCP server (`mcp`)

Users add Jobfily to Claude or ChatGPT as a remote MCP server; Jobfily is also the OAuth authorization server, on the same accounts (ADR 014). Everything is in the api process; the worker never loads it.

```
Assistant ─► POST <origin>/api/mcp (no token) ─► 401, WWW-Authenticate: resource_metadata=…
          ─► GET /.well-known/oauth-protected-resource/api/mcp, /.well-known/oauth-authorization-server
          ─► client_id = its metadata document URL (fetched, checked, kept), or POST /api/oauth/register
Browser   ─► GET /api/oauth/authorize ─► /oauth/consent (web app: sign in first, then Allow or Deny)
          ─► POST /api/oauth/requests/:id/approve (session + Origin) ─► redirect_uri?code&state&iss
Assistant ─► POST /api/oauth/token (code + PKCE verifier) ─► access token (1 h) + refresh token (rotates)
          ─► POST /api/mcp, Bearer ─► token by hash ─► connection limit ─► scope ─► tools ─► the other contexts' use cases
```

- `domain/`: the public URLs from the app's origin, scopes and which tool needs which, who may have a token for which of the two resources (`access.ts`: assistants the MCP server, the Jobfily extension `/api/autofill`, ADR 018), redirect URI matching, client metadata (registration and metadata documents), authorization requests, token judgments (access, refresh rotation and reuse), the bearer challenge, limits (per connection, registrations and authorization requests per IP), caps on employer text.
- `application/`: resolve and register clients, start an authorization, the consent view and answer, the token endpoint, revocation, the bearer check, the per-connection limit, the user's connections. Ports: `McpClients`, `ClientMetadataFetcher`, `AuthorizationStore` (by hash, the plain handle), `Connections` (per user, `userScoped`).
- `infrastructure/`: Kysely stores; `HttpsMetadataFetcher`, which fetches metadata documents from public https addresses only (checked at DNS lookup), with no redirects, in 5 s and 64 KB.
- `interface/`: `WellKnownController`, `OAuthController` (`/oauth/...`), `ConnectionsController` (`/me/connections`), `McpController` (`/mcp`: Origin, bearer, limit, scope, then the SDK's Streamable HTTP transport, stateless), and `mcp-tools.ts`, the server and its instructions, with the thirteen tools in `tools/`, one file for each of the shortlist, tracker, profile and autofill contexts, whose use cases they call. Each tool call is logged with user, client, tool, time and outcome.

The web server routes `/api/*` to the api without its prefix and the two `/.well-known/oauth-*` paths to the api as they are (`apps/web/vite.config.ts` in development, `deploy/jobfily.caddy` in production). The consent page is the web app's `/oauth/consent`.

## Production

Two ways to run it, from one `Dockerfile` and one copy of the site's Caddy routes and headers (`deploy/jobfily.caddy`, imported by `deploy/Caddyfile` and `deploy/Caddyfile.render`).

### Docker Compose on one server

One server runs four containers with Docker Compose (`deploy/compose.yml`, ADR 015); Postgres is Neon (ADR 002). Steps: [deploy.md](deploy.md).

```
Browser, MCP client ─► Caddy :443 (web image: deploy/Caddyfile + the built web app)
                         ├─ /api/* (prefix removed), /.well-known/oauth-* ─► api :3000 ─┐
                         └─ everything else: the web app (index.html for client routes)  │
                       worker (same app image, no port) ─────────────────────────────────┼─► Neon
                       migrate (same app image, once per deploy, before api and worker) ─┘
```

- **Two images from one `Dockerfile`:** `app` (the api's build, the SQL migrations, production dependencies; non-root; `api`, `worker`, `migrate`, `api-health`, `worker-health`) and `web` (Caddy with the built web app), built by name (`--target`).
- **Caddy** terminates HTTPS (automatic certificates), sends the api one `X-Forwarded-For` address, the one it was reached from (the api runs with `TRUST_PROXY_HOPS=1`), writes api answers through without holding them, and adds the security headers to every response: HSTS, `nosniff`, `Referrer-Policy`, `Permissions-Policy` and a CSP with no inline code and `frame-ancestors 'none'`. `index.html` is never cached without a check; hashed files under `/assets/` are cached for a year.
- **Health:** the api's container checks `/health` with the database up; the worker's checks that the newest worker on its host is live in pg-boss's instance registry and running its job loops (`modules/platform/application/worker-health.ts`).
- **Proof:** `pnpm test:smoke` (`e2e/smoke/`) runs the same images and compose file with a local Postgres and checks all of this through Caddy, a browser included.

### Render

A Blueprint (`render.yaml`, ADR 017) in Frankfurt: a web service, a background worker and Render Postgres 16 with no outside access. Steps: [deploy-render.md](deploy-render.md).

```
Visitor ─► Cloudflare ─► Render's load balancer (HTTPS) ─► jobfily-web, one container:
                                                            Caddy :PORT (deploy/Caddyfile.render)
                                                              └─ /api/*, /.well-known/oauth-* ─► api 127.0.0.1:3000 ─┐
jobfily-worker (same image, `jobfily worker`) ────────────────────────────────────────────────────────────────────┼─► Render Postgres
pre-deploy on both services: `jobfily migrate up` (a Postgres advisory lock: two at once are safe) ─────────────────┘   (private network)
```

- **One image:** the Dockerfile's last stage, `render` (Render builds the last stage): the `app` image plus Caddy, `Caddyfile.render` and the built web app. Its command, `deploy/render-start.sh`, runs Caddy and the api together; when either ends, the container exits so Render restarts it, and SIGTERM reaches both.
- **The api listens on `127.0.0.1` only** (`LISTEN_HOST`), so nothing on Render's private network reaches it without Caddy.
- **Client IP:** Caddy trusts Render's private addresses only, reads `CF-Connecting-IP` from them (else `X-Forwarded-For` right to left), and sends the api that one address; the api runs with `TRUST_PROXY_HOPS=1`.
- **Proof:** `pnpm test:render-smoke` (`e2e/render-smoke/`) builds the default stage, runs it as the Blueprint does against a local Postgres with a stand-in for Render's proxies, and checks the routes, headers, migrations, worker, client IP and process handling.

## Domain

| Thing                          | What it is                                                                            | Rules                                                                                                                                                                                                                                          |
| ------------------------------ | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Company                        | an employer                                                                           | can exist before its board is found                                                                                                                                                                                                            |
| Board                          | one company's page on one job site                                                    | a company can have several; states: candidate → active → dead                                                                                                                                                                                  |
| Posting                        | one listing seen on a board                                                           | non-developer postings keep only a small row (id, link, hash, verdict) so they are not judged again                                                                                                                                            |
| Job                            | one opening at one company                                                            | facts stored once and shared by all users; each fact keeps the words it came from, or "not stated"; the same opening on two boards is one job, its facts from one lead posting; open → closed, and open again when its posting is listed again |
| User, Filters                  | a person, and what they are looking for                                               | role, level, countries, arrangement, visa, years, stack                                                                                                                                                                                        |
| Profile                        | the user's field, the answers forms ask, the CV, and (planned) facts read from the CV | answers are optional and never guessed; facts are the only source for anything Jobfily writes                                                                                                                                                  |
| Shortlist                      | jobs whose facts pass the user's filters                                              | computed on each visit, never stored; missing facts never drop a job, contradicting ones do; dated by the opening's newest listing; each job carries its reasons and quotes                                                                    |
| Prepared application (planned) | tailored CV and answers for one job                                                   | each line points to the profile fact it uses; waiting for input → ready                                                                                                                                                                        |
| Saved answer                   | an answer to a form's question the user agreed to keep, for every job or for one      | reused when a later form asks the same question (case, punctuation and accents aside, never reworded); one about a company never leaves its job                                                                                                |
| Autofill run                   | the last time the extension filled a job's form                                       | its state, counts and questions, never the answers; belongs to the job's card                                                                                                                                                                  |
| Application                    | where a job stands for the user                                                       | saved, applied, interviewing, offer, rejected or closed (with why); any stage to any other; no reply in 30 days → closed; every Applied records how it was confirmed                                                                           |

A changed posting stays the same job while its key (company, cleaned title, place) is the same: its facts are read again, and a user who already prepared it sees a "posting changed" flag. A new title or place is a new key, and the posting moves to that key's job.

## Product rules

- **No API keys.** Users never paste a key (ADR 006). The catalog's AI is ours; personal AI runs on the user's own Claude or ChatGPT plan.
- **The user submits.** No server-side submission, no getting past bot checks (ADR 007). The browser extension fills a form and stops before Submit (ADR 018).

Decision records: [`adr/`](adr/).
