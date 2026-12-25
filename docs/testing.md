# Testing

Every feature is a vertical slice (database → worker/API → screen) and ships with the tests and evals for each layer that applies. The failing test is committed before the code, and every bug fix arrives with a test that failed first.

## Layers

| Layer                  | What it proves                                                                                                             | Real parts                                                                     | Allowed stand-ins                                                                      | Runs                    |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- | ----------------------- |
| **Unit**               | one pure function's rules: tagger, dedup key, skill bits, form answers                                                     | trimmed real postings as inputs                                                | none needed                                                                            | every push              |
| **Integration**        | our code with the real database and queue: constraints, migrations, pg-boss, HTTP routes through NestJS                    | Postgres 16 (Testcontainers, a fresh database per file), pg-boss, the Nest app | outside services only, as recorded real responses                                      | every push              |
| **Contract**           | each job board still answers in the shape our adapter expects                                                              | recorded real responses in `__fixtures__/`                                     | —                                                                                      | every push              |
| **MCP and agent flow** | the MCP tools, per-user isolation over OAuth; with Prepare (planned), its rules: fact check, max 2 revisions, drop-and-ask | the real MCP server, real Postgres                                             | the assistant replays recorded real tool calls (the model's quality is the evals' job) | every push              |
| **End to end**         | a user's flow through the real web app, API, worker and database                                                           | Playwright in Chrome                                                           | AI provider replays recorded replies                                                   | every push to main      |
| **Deploy smoke**       | the production images and compose file work together: routing, headers, migrations, health, the CSP in a browser           | the built images, Caddy, Compose, Postgres 16, Playwright in Chrome            | an echoing stand-in behind a second Caddy, to see what Caddy forwards                  | every push              |
| **Evals**              | quality against labelled sets ([`evals.md`](evals.md))                                                                     | real code; real models for AI evals                                            | —                                                                                      | CI / before release     |
| **Performance**        | speed under a stated load, as pass/fail limits                                                                             | the real catalog on Neon                                                       | —                                                                                      | nightly, before release |
| **Mutation**           | the tests catch bugs: Stryker changes the code and the tests must fail                                                     | Stryker on `domain/` and the scorers                                           | —                                                                                      | PRs touching domain     |

One unit spec starts a process: the CV's text (`modules/profile/infrastructure/pdf-text.spec.ts`) is read by the real sandboxed reader from small PDFs of made-up people, hostile ones included, because the limits are the point.

## The extension

Filling a stranger's form is mostly about that form, so the tests use real ones.

- **Unit** (`apps/extension/src/**/*.spec.ts`, Vitest): each site adapter runs in jsdom on saved copies of real public forms (`src/sites/__fixtures__/<site>/`, scripts taken out), the answer rules on 1,373 questions of about 130 real forms (`src/answers/__fixtures__/questions.jsonl`), each with the answer a made-up applicant must get or "left for the user", and what may be pressed, how a page is walked and the state of a fill on their own. No browser, Docker or network.
- **End to end** (`e2e/tests/extension/`): the built extension in Chromium with the real web app, API and database: connecting, filling, saving what was typed, applied, and each way a fill can fail. Every other site is served from this computer (`job-sites.ts`): the browser resolves every outside name to it, so no test can reach a real job site.
- **It never submits** (`never-submits.spec.ts`): the extension is run over pages made to trick it (a Next or Continue button that submits, sends with `fetch` or makes an account; a form that sends itself) and over every saved real form. The test fails on a click on a button that sends, on Enter, on a field given the focus, or on anything posted to the site's server.
- **By hand, before a release:** the real sites change without notice, and no automatic test opens them. Open a form on each of the four sites, click Autofill, read what it filled, and close the tab without submitting.

```sh
pnpm --filter @jobfily/extension test:unit
# one browser spec; it builds the extension for the test's own address by itself
pnpm --filter @jobfily/api build && pnpm --filter @jobfily/web build
pnpm --filter @jobfily/e2e exec playwright test tests/extension/never-submits.spec.ts
```

## A test doesn't count when it

1. stubs the thing it is testing;
2. only checks that a stub was called;
3. only compares a snapshot;
4. can't fail (no check on the result);
5. tests the framework instead of our rule;
6. uses made-up data where a trimmed real posting or form exists.

Test names state the rule they guard, e.g. "London and Berlin Backend Engineer get different dedup keys".

## Performance limits

The targets. `pnpm --filter @jobfily/api bench-shortlist` and `bench-daily-fetch` time the first and third by hand; the load test that checks them nightly is not built yet.

| What            | Load                           | Limit                                                                                                                       |
| --------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Shortlist API   | 20 users at once for 5 minutes | p95 < 500 ms, p99 < 1 s, 0 errors                                                                                           |
| Other read APIs | same                           | p95 < 200 ms                                                                                                                |
| Daily fetch     | all active boards              | < 3 h; code tagging ≥ 500 jobs a minute, model tagging within its daily spend cap; no board skipped without a logged reason |
| Prepare         | the 90 eval runs               | median < 90 s, p95 < 3 min per job                                                                                          |

## Commands

```sh
pnpm test:unit
pnpm test:integration                 # needs Docker
pnpm --filter @jobfily/api test:mutation
pnpm test:e2e
pnpm test:smoke                       # builds the images; needs Docker
```
