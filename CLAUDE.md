# Joblify: notes for agents

Joblify is an AI-native job-search app for developers. A shared job catalog is tagged once per job (by code rules; also by Claude Haiku where it is switched on, run through the Claude Code CLI behind the `TagModel` port, every tag quoting the posting and checked by code), and a shortlist is one query over those tags. Users work in the web app and through their own Claude or ChatGPT via Joblify's MCP server: the shortlist, the tracker, the work history, draft answers for a job's form. A Chrome extension fills application forms from what the user saved, with no model (ADR 018). Planned: their assistant writes a tailored CV, and the server's fact check keeps only lines backed by the user's profile (ADR 010). The user presses Submit. No API keys (ADRs 006, 007, 010, 012). How a thing is proven (tests, evals) matters as much as the thing.

The name people see is Joblify. Code names keep the older spelling `jobfily`: the `@jobfily/*` packages, `JOBFILY_*` settings, cookie names, the Render services and the database. Don't rename those.

Docs: `docs/architecture.md`, `docs/data-model.md` (data rules 1-10), `docs/evals.md` (evals 1-14), `docs/testing.md`, and decision records in `docs/adr/`.

## Stack

- pnpm workspace on Node 26:
  - `apps/api`: NestJS. One codebase, two processes: `main.api.ts` (HTTP) and `main.worker.ts` (queue). ADR 001.
  - `apps/web`: React + Vite.
  - `apps/extension`: the Chrome extension (Manifest V3) that fills forms. ADR 018, and its own README.
  - `packages/shared`: zod schemas shared by api, web and extension.
  - `e2e`: Playwright.
- Postgres 16 (Neon with Docker Compose, Render Postgres on Render; ADRs 002, 015, 017), Kysely with plain SQL migrations (ADR 011), and pg-boss as the queue in the same database (ADR 003).

## Architecture (CI enforces it, see `eslint.config.js` and `src/architecture.spec.ts`)

`apps/api/src/modules/<context>/` has four layers, and dependencies point inward only:

| Layer             | Holds                                                                                     | May import                             |
| ----------------- | ----------------------------------------------------------------------------------------- | -------------------------------------- |
| `domain/`         | pure rules and types: tagger, dedup key, skill bits, saved answers                        | only `domain/` and `src/shared/`       |
| `application/`    | use cases, plus the **ports** (interfaces) they need                                      | `domain/`, `shared/`                   |
| `infrastructure/` | adapters that fill ports: Kysely repositories, pg-boss, board HTTP clients, LLM providers | `application/`, `domain/`, `database/` |
| `interface/`      | NestJS controllers, queue handlers, `*.module.ts` wiring                                  | everything                             |

- **No Nest in use cases.** A use case is a plain class taking its ports in the constructor. The module wires it with `useFactory`; copy `modules/platform/`.
- **Contexts:** `platform` (health, queue), `catalog` (boards, postings, jobs, tagger), `identity`, `shortlist`, `tracker`, `profile`, `autofill` (saved answers, the extension's routes), `places` (city search), `mcp`, `stats` (the owner's site counts); planned: `prepare`.
- **Time comes from a `Clock`** (`src/shared/clock.ts`), never `new Date()` in a rule.
- **Every per-user query goes through a repository method that takes `userId`** first, on `userScoped(db)` (`src/database/user-scope.ts`), which refuses a query on a per-user table that does not filter on its user (data rule 7). A new per-user table goes in `USER_SCOPED_TABLES`.

## The extension (`apps/extension`, map and rules in its README)

- `fill/` is one run in the service worker, `form/` one page, `sites/` one adapter per job site plus a general one, `answers/` what to answer, `page/` what the user sees in the form's tab. `sites/` knows nothing about the user and `answers/` nothing about pages; `form/types.ts` is the contract between them.
- **Every click on a button goes through `press()`** (`form/safety.ts`), which refuses one that could submit, and Next and Continue: the user presses those. A fill never focuses a field or sends Enter.
- **Never a guess.** An answer is what the user saved, or the question is left for them. Consents, signatures and person checks are always left. A new answer rule comes with the real questions it must answer and those it must leave (`answers/__fixtures__/questions.jsonl`).
- **Adding a job site:** the seven steps in `apps/extension/README.md`. Its tests run on saved copies of its real forms.
- **No permission is added** without a line on why in `manifest.ts`, ADR 018 and the privacy page.

## TDD and tests

- **Red first.** For every behaviour, the failing test is committed before the code (`test: ...`, then `feat: ...`). A bug fix arrives with a test that failed before it.
- Test names state the rule they guard, e.g. "London and Berlin Backend Engineer get different dedup keys".
- **Layers:**
  - unit: `*.spec.ts` next to the code;
  - integration: `*.int.spec.ts`, against real Postgres 16 via Testcontainers, a fresh database per file (`createTestDatabase()`);
  - contract: recorded real responses in `__fixtures__/`;
  - end to end: `e2e/`;
  - evals: `evals/`;
  - performance: limits in `docs/testing.md`, timed by the `bench-*` scripts;
  - mutation: Stryker on `domain/`, score ≥ 80.
- **A test doesn't count (it fails review) when it:**
  1. stubs the thing it is testing;
  2. only checks that a stub was called;
  3. only compares a snapshot;
  4. can't fail (no check on the result);
  5. tests the framework instead of our rule;
  6. uses made-up data where a trimmed real posting or form exists.
- **Allowed stand-ins are outside services only:** AI providers and job boards, as recorded real replies. Never stand in for our own database, queue or use case in an integration test.
- **Fixtures are trimmed copies of real public postings**, with the board and posting named in a comment. If no real sample exists for a case, say so; don't invent one.
- **Eval hidden splits** live outside the repo (`JOBFILY_HIDDEN_EVALS_DIR`). Code under test is tuned on `evals/*/tune.json` only: whoever writes it never reads the hidden split and never runs `pnpm eval ... --hidden`. A maintainer runs the hidden split once per frozen commit; a fail is reported and fixed with new tune data, never by tuning against hidden items.

## Database

- Migrations are `apps/api/src/database/migrations/NNNN_name.up.sql` plus a `.down.sql`. Every up has a down, and the number is unique. Take the next free one.
- `database/schema.ts` (the Kysely types) changes in the same commit as the migration.
- Data rules (`docs/data-model.md`), in short:
  - Every per-user table has `user_id ... references users on delete cascade`, and its main index leads with `user_id` (rules 1, 6).
  - `CHECK` lists for `status`, `stage`, `level`, `role` and `verdict`; `timestamptz` for every time; `NOT NULL` where a value is required (rule 5).
  - Write only what changed: no daily `last_seen` updates (rule 3).
  - Skill bit positions are fixed forever; a removed skill is retired and its position never reused (rule 4).
  - The shortlist refuses a request with no role and adds last-30-days when no date is given (rule 8).

## Security and privacy

- **No secrets.**
  - Never commit a `.env`, key or connection string. CI runs gitleaks.
  - Error messages carry variable names, never values (`loadConfig`).
- **We never ask for or hold a user's API key** (ADR 006). Personal AI runs in the user's own assistant through MCP; what it sends back (draft answers, the work history) is checked for shape and size only, stored as given, and reviewed by the user on the form (ADR 014). A CV it writes will have to pass the server's fact check first (ADR 010, planned).
- **Made-up profiles only** in tests and evals. No real person's CV, name or contact details.
- **We never press Submit** on an application form (ADRs 007, 018). The extension's token works only on `/autofill`, and an assistant's never does.
- **Stage files by path.** Never `git add -A`.

## Commands

```
pnpm install
pnpm lint && pnpm typecheck
pnpm test:unit
pnpm test:integration        # needs Docker running
pnpm --filter @jobfily/api test:mutation
pnpm --filter @jobfily/extension test:unit
pnpm test:e2e               # builds the api and the web app first; needs Docker and Chromium
```

## When several branches are worked on at once

- Work in a git worktree of your own, and keep to the folders your task is about. Agree on migration numbers first: each is used once.
- Say so in the pull request when you add a dependency: a changed lockfile conflicts with the other branches.
- **Shell commands:**
  - Run them in the foreground only.
  - Set the Bash tool `timeout` to 600000 for install, test and build.
  - Wrap long ones as `perl -e 'alarm 500; exec @ARGV' <cmd> > LOG 2>&1` and read the log.
  - Integration tests start Postgres containers; run them through the lock so worktrees take turns: `perl scripts/int-lock.pl pnpm test:integration > LOG 2>&1` (from the repo root).
- **Finish** with `pnpm lint`, `pnpm typecheck`, and the unit and integration tests green. Commit on your branch with the red commit before the green one.
