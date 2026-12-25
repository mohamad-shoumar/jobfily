# Joblify

Joblify is an AI-native job-search app for software developers. It reads the public job boards of thousands of companies every day and tags each opening once (role, level, years, place, skills), every tag quoting the posting; the tags come from code rules, and an AI tagger (Claude Haiku), off by default, reads the postings again, with code checking each quote. You work with it from your own Claude or ChatGPT: ask for jobs that fit your filters, then ask it to draft answers for a job's form. Autofill, the browser extension, fills the form in; you check it, and **you** press Submit. Still to come: a tailored CV for each job, with every line your assistant writes checked by code against your profile.

> **Status: live, in active development.** Joblify is deployed and reads the job boards every day. The job catalog works end to end. The tagger is being improved against its evals. Sign-in (email link or Google), the welcome steps (your field of work, CV, where you live with a city search, the answers application forms ask, and connecting an assistant), saved filters (beside the list), the shortlist, "not for me", the list of jobs you hid and the tracker work in the web app, which also has a home page, an account page (what is connected, log out, delete the account), a profile page (work history and saved answers) and a privacy page. The same works from Claude or ChatGPT through the MCP server (with OAuth). Autofill works on the application forms of Greenhouse, Lever, Ashby and Workable, and on other job sites you allow; the extension is not in the Chrome Web Store yet, so you build it yourself. Prepare (a tailored CV for each job) is planned. See the [roadmap](#roadmap).

## Features

- **One catalog for every user.** It fetches Greenhouse, Ashby, Lever and Workable boards daily, and writes only what changed. The same opening posted twice becomes one job.
- **Tags you can check.** Each posting is tagged once for everyone (by code rules, and by an AI model where it is switched on); every tag (role, level, years, remote/hybrid/on-site, countries, skills) must quote the posting, and code checks the quote, or the tag says "not stated". Missing information never hides a job ([ADR 012](docs/adr/012-ai-in-three-places.md)).
- **A fast, quiet shortlist.** One query over the tags. Each job shows its company, place, level, the day it was listed and your skills it names; its drawer shows the posting with the words behind its tags marked. Missing information never drops a job; only evidence against a filter does ([ADR 005](docs/adr/005-shortlist-query-over-tags.md)). Signed in, your filters are saved, and a job you mark "not for me" never comes back.
- **A tracker for what comes next.** Save a job from the shortlist and follow it from saved to applied, interviewing and an offer. An Applied card on which nothing changed for 30 days moves to Closed, and you can move it back.
- **Works inside your own assistant.** Add Joblify to Claude or ChatGPT as an MCP connector and sign in once: your assistant can search your shortlist, read a job's ad, change your filters, hide jobs, keep your tracker, fill in your work history from your CV, and draft answers for a job's form, which Autofill fills in and you check before you submit. It runs on the plan you already pay for: no API keys ([ADR 006](docs/adr/006-no-user-api-keys.md), [ADR 014](docs/adr/014-mcp-server-and-oauth.md)).
- **Nothing invented** _(planned)_. Whatever model writes your CV and answers, the server checks every number, skill, employer and quote against your profile, sends failing lines back, and asks you for what is missing ([ADR 010](docs/adr/010-prepare-agent.md)).
- **Autofill.** Click **Autofill** on a job, and the Joblify extension for Chrome, Edge, Brave and Arc opens its application form and fills it from your profile, work history, saved answers and CV, with no AI and no guesses. What it does not know it leaves to you, marked on the form, and saves what you type there as you go, with Undo, for that job and, when the question is the same everywhere, for the next ones ([ADR 018](docs/adr/018-extension-fills-the-user-submits.md), [how to install it](#the-browser-extension)).
- **You press Submit.** Joblify never submits for you and never gets past bot checks ([ADR 007](docs/adr/007-user-presses-submit.md)).

## Quick start

You need Node 26, pnpm 9 and Docker.

```sh
pnpm install

# Postgres 16 for local runs
docker run -d --name jobfily-db -p 5432:5432 \
  -e POSTGRES_USER=jobfily -e POSTGRES_PASSWORD=jobfily -e POSTGRES_DB=jobfily \
  postgres:16-alpine

cp .env.example .env
set -a && . ./.env && set +a

pnpm --filter @jobfily/api migrate          # apply the SQL migrations
pnpm --filter @jobfily/api build
pnpm --filter @jobfily/api start:api        # HTTP api on :3000
pnpm --filter @jobfily/api start:worker     # queue worker (another terminal, same env)
pnpm --filter @jobfily/web dev              # web app on :5173
```

`GET http://localhost:3000/health` reports the database and the queue.

Open http://localhost:5173 and sign in with your email: outside production the link is written to the api's log (`Sign-in link for ...`), not emailed. To try "Continue with Google", set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from a Google OAuth client whose redirect URI is `http://localhost:5173/api/auth/google/callback` ([ADR 009](docs/adr/009-sign-in.md)).

Each developer posting is attached to one job per opening as it is fetched ([ADR 013](docs/adr/013-one-job-per-opening-by-pair-rule.md)). A catalog filled before that step existed, or before its pair rule, can catch up with `pnpm attach-backlog --dry-run` (counts the developer postings with no job, and those on a job the pair rule has not judged, by board) and `pnpm attach-backlog` (queues a fetch of those boards for the worker).

The public shortlist is at `GET http://localhost:3000/shortlist?roles=backend` (at least one role; see `packages/shared/src/shortlist.ts` for the other filters) and on the web app's Shortlist page when signed out. Signed in, the web app's welcome steps ask your field, what you are looking for (saved as your filters, `PUT /me/filters`) and, optionally, your CV and the answers application forms ask (`PATCH /me/profile`, `PUT /me/resume`, [ADR 016](docs/adr/016-profile-and-answers.md)); then it shows your shortlist (`GET /me/shortlist`), where "Not for me" takes a job off it for good in one click (`POST /me/jobs/:id/hide`). The account page links to the jobs you hid (`GET /me/jobs/hidden`), where one can be shown again (`DELETE /me/jobs/:id/hide`), and to your profile: the jobs and schools forms ask for (`PUT /me/work-history`) and your saved answers (`/me/answers`). To try it, or time it, on a made-up catalog shaped like the real one, use an empty database:

```sh
pnpm --filter @jobfily/api seed-catalog       # 56k open jobs, made-up companies; --jobs N for fewer
pnpm --filter @jobfily/api bench-shortlist    # p50 / p95 per filter shape; --users N, --hidden N, --explain
pnpm --filter @jobfily/api bench-daily-fetch  # the daily fetch against a local stand-in board host
pnpm title-weights                            # weigh title words now (the worker does it daily)
```

## Add Joblify to Claude or ChatGPT

Joblify is a remote MCP server at `<your Joblify address>/api/mcp`, with its own OAuth sign-in ([ADR 014](docs/adr/014-mcp-server-and-oauth.md)). It needs a public https address: assistants connect from their own servers.

Steps as the assistants' own documentation gave them on 2026-12-03; they change often.

- **Claude** (claude.ai, Claude Desktop): open [your connectors](https://claude.ai/customize/connectors), select **Add**, then **Add custom connector**, paste `https://<your Joblify address>/api/mcp` and click **Continue**. Keep the sign-in Claude detects (OAuth, with Claude's OAuth client: its client ID metadata document), click **Add**, then **Connect**. On Team and Enterprise plans an Owner adds it under **Organization settings > Connectors**, and each member connects; the Free plan allows one custom connector. Joblify's consent page opens: sign in, check that it names Claude (details checked at claude.ai) and that you go back to claude.ai, and allow it.
- **Claude Code** identifies itself with its own client ID metadata document and a loopback redirect: `claude mcp add --transport http jobfily https://<your Joblify address>/api/mcp`. The consent page then warns that the app runs on your computer.
- **ChatGPT**: at [chatgpt.com/plugins](https://chatgpt.com/plugins), select the plus button, then **Add custom MCP server**, enter a name, the URL above and OAuth as the authentication, and **Create as a plugin**; account and workspace policies decide who may add one. For users on ChatGPT's Free, Plus and Pro plans, Joblify has to be published through OpenAI's app review first ([ADR 012](docs/adr/012-ai-in-three-places.md)).
- **Other MCP clients** work the same way, by a client ID metadata document or by registering themselves (dynamic client registration); for the latter the consent page says the name is the app's own.

The web app's home and account pages show this address, built from the page's own origin. Your account page lists the assistants and the extension you connected; "Disconnect" ends one at once, and "Log out everywhere" ends every session and every connection. What an assistant may do is fixed when you connect it: one connected before the tracker, CV and work history tools existed keeps the shortlist tools only, until you disconnect it and add Joblify again. The web server in front of the app must send `/api/*` to the api without its prefix and `/.well-known/oauth-authorization-server` and `/.well-known/oauth-protected-resource/...` to the api as they are, as `apps/web/vite.config.ts` does locally and `deploy/jobfily.caddy` does in production, which also sends `Content-Security-Policy: frame-ancestors 'none'` with every page.

The AI tagger is off by default, so a fresh clone never calls a model. To try it, sign in to the Claude Code CLI, set `CATALOG_AI_TAGGER=claude-cli` and a daily cap such as `CATALOG_AI_DAILY_USD=0.50` before starting the worker. `pnpm ai-backfill --dry-run` shows how many recent postings the model has not read, what that would cost, and today's spend against the cap; without `--dry-run` it reads them itself, no worker needed (`CATALOG_AI_DAILY_USD=0.50 pnpm ai-backfill --limit 100`).

## The browser extension

Click **Autofill** on any job in the web app: without the extension, the dialog that opens tells you how to install it. Where the deploy has published it in the Chrome Web Store (`VITE_EXTENSION_STORE_URL`, see [docs/deploy-render.md](docs/deploy-render.md#chrome-web-store)), that is one **Add to Chrome** button, for Chrome, Edge, Brave and Arc; to update it, the browser does that by itself. The steps to build it yourself are under it, and are all the dialog shows until then, with this Joblify's own address in them, ready to copy. In short: you build the extension from this repository for that address, load the folder `apps/extension/dist` on `chrome://extensions` (Developer mode, **Load unpacked**), reload the Joblify page and connect it to your account. The build command, for a Joblify at `https://jobfily.example`:

```sh
JOBFILY_ORIGIN=https://jobfily.example pnpm --filter @jobfily/extension build
```

- **The address is fixed at build time.** It is the web app's origin (https, or http on localhost, with no path); left out, it is `http://localhost:5173`, for development. A build for one address does nothing on another.
- **To update it** after a `git pull`: run `pnpm install` and the same build command, press the reload arrow on the extension's card on `chrome://extensions`, then reload the Joblify page. It stays connected.
- **Other job sites** are off until you allow them in the extension's options.
- **To remove it:** **Disconnect** on your account page or in the extension's options, then remove it on `chrome://extensions`.

How the code is laid out, how to add a job site, and how to build the zip for the Chrome Web Store: [apps/extension/README.md](apps/extension/README.md).

## Self-hosting

Two ways, from the same `Dockerfile` and the same Caddy routes and headers (`deploy/jobfily.caddy`):

- **Your own server with Docker Compose:** Caddy (HTTPS, security headers, the web app), the api and the worker from one image, and a migration step before each start, with the database on Neon ([ADR 015](docs/adr/015-images-caddy-compose.md)). [docs/deploy.md](docs/deploy.md) walks through the server, Neon, DNS, the env file, the first deploy, updates, rollbacks, backups and logs. `pnpm test:smoke` runs the same images and compose file locally with Postgres in Docker.
- **Render, from the Blueprint `render.yaml`:** a web service running Caddy and the api in one container, a background worker, and Render Postgres 16 on the private network, in Frankfurt; migrations run before each deploy ([ADR 017](docs/adr/017-render.md)). [docs/deploy-render.md](docs/deploy-render.md) walks through creating the Blueprint, the values it asks for, the domain, loading the boards, first checks, rollbacks and backups. `pnpm test:render-smoke` runs the Render image locally the way the Blueprint does.

What the privacy page and footer show (hosting, mail provider, privacy contact, source code link) is set when the web app is built, from `VITE_HOSTING`, `VITE_MAIL_PROVIDER`, `VITE_PRIVACY_CONTACT` and `VITE_SOURCE_CODE_URL`; unset, the page says so and no source code link is shown.

The site's owners (`OWNER_EMAILS`, sign-in emails separated by commas) see the whole site's counts at `/stats`, linked from their account page: sign-ups (total, last 7 and 30 days, per day), welcome steps finished, connected extensions and assistants, Autofill runs, tracker stages and open jobs, with nothing about any one person. For anyone else the page and `GET /api/owner/stats` answer as a page that does not exist.

Sign-in emails go out through Resend's HTTP API (`MAIL_SENDER=resend`, `RESEND_API_KEY`, `MAIL_FROM`); with `NODE_ENV=production` the api refuses to start without them. Boards are loaded from a CSV list (`ats,slug,company`, optionally `region` for Lever boards hosted in the EU) with `boards import` in the app image, or `pnpm boards-import <file>` in development.

## How it's built

| Part      | Stack                                                                                                            |
| --------- | ---------------------------------------------------------------------------------------------------------------- |
| API       | NestJS 11, TypeScript (strict), zod                                                                              |
| Worker    | the same codebase as a second process, pg-boss queue in Postgres                                                 |
| Database  | Postgres 16, Kysely with plain SQL migrations                                                                    |
| Web       | React 19, Vite                                                                                                   |
| Extension | Chrome Manifest V3, TypeScript, no framework                                                                     |
| AI        | MCP server for Claude and ChatGPT; Claude Haiku for catalog tagging, through the Claude Code CLI, off by default |
| Tests     | Vitest, Testcontainers, Playwright, Stryker                                                                      |

- **Clean architecture.** Each module has `domain → application (ports) → infrastructure (adapters) → interface` layers. The layer rules are lint errors, and a test proves they catch violations. See [docs/architecture.md](docs/architecture.md).
- **Test-driven.** A failing test lands before the code, and every bug fix comes with a test that failed first.
- **No fakes of our own code.** Integration tests run on real Postgres in Testcontainers, with a fresh database per file. Job boards, application forms and AI providers are replaced only by recorded real ones. See [docs/testing.md](docs/testing.md).
- **Evals before code.** Every quality target is written down and labelled before the code exists. The labels are split into a tune set and a hidden set kept outside the repo. See [docs/evals.md](docs/evals.md).
- **Security.**
  - The database refuses bad data: `CHECK` lists, partial unique indexes, triggers.
  - The HTTP client talks only to allow-listed job board hosts; the catalog model runs as a `claude -p` child process with no tools, no shell, no settings files and an empty working folder, and a model tag is stored only after code finds its quote in the posting.
  - Parsing runs in linear time with size caps on untrusted text.
  - Config errors name the variable, never its value.
  - Sign-in without passwords: single-use email links and Google OpenID Connect with PKCE, the ID token verified by our own code. Only hashes of tokens are stored, sessions live in httpOnly SameSite cookies, and state changes need the app's `Origin`. Every per-user query must filter on its user, or it is refused before it reaches the database ([ADR 009](docs/adr/009-sign-in.md)).
  - The MCP server's OAuth: PKCE (S256 only), exact redirect URIs, tokens bound to the server (RFC 8707), short-lived opaque access tokens and rotating refresh tokens stored as hashes, a reused refresh token revoking the whole connection, client metadata documents fetched from public addresses only, and job ads returned as data marked as the employer's, never as instructions ([ADR 014](docs/adr/014-mcp-server-and-oauth.md)).
  - The extension's token works on its own routes only, and an assistant's never does; only the app's own pages may message it; and every click on a button goes through one function that refuses a button that could submit or go on to another page ([ADR 018](docs/adr/018-extension-fills-the-user-submits.md)).
  - CI runs gitleaks, with pinned actions and read-only permissions.

## Project layout

```
apps/api         NestJS api + worker (src/modules/<context>/{domain,application,infrastructure,interface})
apps/web         React app (pages, plain CSS design tokens in src/styles)
apps/extension   Chrome extension that fills application forms (apps/extension/README.md)
packages/shared  zod schemas shared by the api, the web app and the extension
e2e              Playwright tests
evals            labelled tune sets and labelling rules
docs             architecture, data model, evals, testing, decision records (docs/adr)
```

## Tests and evals

```sh
pnpm lint && pnpm typecheck
pnpm test:unit
pnpm test:integration                     # needs Docker
pnpm test:e2e                             # the web app and the extension, in Chromium; needs Docker
pnpm --filter @jobfily/extension test:unit  # the extension alone, on saved copies of real forms
pnpm test:smoke                           # the deploy images and compose file; needs Docker
pnpm --filter @jobfily/api test:mutation  # Stryker, break threshold 80%
pnpm eval tagger                          # or: pnpm eval dedup
```

## Roadmap

- [x] Walking skeleton: api and worker from one build, migrations, queue round trip, web shell, end-to-end test
- [x] Job board readers for Greenhouse, Ashby, Lever and Workable, with a guarded HTTP client
- [x] Catalog tables, fixed skill positions, daily fetch that writes only changes
- [x] Eval runner with tune and hidden splits; labelled tagger and dedup sets
- [ ] AI catalog tagger with checked quotes, meeting its targets on the hidden set (in progress)
- [ ] One job per opening across boards (pair rule on key, text and requisition meets eval 5's targets on tune; hidden run pending)
- [ ] Sign-in and a ranked shortlist (p95 < 500 ms) (sign-in, the welcome steps, saved filters, "not for me", `GET /me/shortlist`, and the web screens (home, sign-in, welcome, shortlist, jobs you hid, account, privacy; phone and desktop, light and dark) are built and tested, eval 13 included; what remains: eval 4's labels, and eval 14 on hosted Postgres)
- [ ] MCP server with OAuth: search, postings, profile, shortlist (the OAuth server, the consent page, and tools for the shortlist, filters, hidden jobs, postings, tracker, CV, work history and a job's form are built and tested, eval 13 included; what remains: the 2026-07-28 transport, and eval 11 in real Claude and ChatGPT)
- [x] Tracker: saved, applied, stages
- [x] Autofill: the extension for Greenhouse, Lever, Ashby, Workable and other forms that need no account; your saved answers; drafts for a job's form from your own assistant
- [ ] Autofill on job sites where you need an account first (today it stops there and tells you)
- [ ] The extension in the Chrome Web Store
- [ ] Profile and answer bank (the welcome steps' answers, the work history, the saved answers and their page are built and tested; what remains: the facts a tailored CV may cite)
- [ ] Prepare through MCP: a tailored CV for each job, with the server-side fact check
- [ ] Built-in AI quota for users without a Claude or ChatGPT plan
- [x] Deploy: live on Render from the Blueprint, with Resend for sign-in emails, the boards loaded and the daily clean-up
- [ ] Load tests, deletion tests

## Contributing

Issues and pull requests are welcome. Please read [CLAUDE.md](CLAUDE.md) first: it holds the architecture rules, the test rules and the working conventions, for people and coding agents alike. Run `pnpm lint`, `pnpm typecheck` and the unit and integration tests before opening a PR.

## License

[MIT](LICENSE)

## Data

City search uses data from [GeoNames](https://www.geonames.org/) (cities with 15,000 people or more, and region names), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The compact copy is `apps/api/src/modules/places/infrastructure/cities.tsv.gz`; `apps/api/src/modules/places/interface/build-places.cli.ts` says how to build it again.

The postings, application forms and questions in the tests and evals (`__fixtures__/`, `evals/`) are trimmed copies of public pages, kept to test against what job sites really send. Their text and names belong to the companies that published them and are not covered by this repository's [MIT licence](LICENSE).
