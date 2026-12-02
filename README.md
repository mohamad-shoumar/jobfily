# Jobfily

Jobfily is a job-search app for software developers. It reads the public job boards of thousands of companies every day, tags each opening by code (role, level, years, place, skills, each with the words it came from) and turns that into a shortlist you can trust. For a job you pick, an AI agent prepares a tailored CV and answers to the application form. Every line is traced to your own profile, and nothing is invented. A Chrome extension fills in the form, and **you** press Submit.

> **Status: early development.** The job catalog works end to end. The tagger is being tuned against its evals, and the shortlist, the Prepare agent, the extension and the MCP server are planned. See the [roadmap](#roadmap).

## Features

- **One catalog for every user.** It fetches Greenhouse, Ashby, Lever and Workable boards daily, and writes only what changed. The same opening posted twice becomes one job.
- **Tags you can check.** Each tag (role, level, years, remote/hybrid/on-site, countries, skills) keeps the exact words behind it, or says "not stated". Missing information never hides a job.
- **A shortlist decided by code, not a model.** It is a single query over the tags. Every job shows why it is there, and it works without an AI key ([ADR 005](docs/adr/005-shortlist-by-code.md)).
- **Prepare, an agent with a fact check** _(planned)_. A LangGraph agent writes the tailored CV and form answers. A code-level fact check drops any number, skill, employer or quote that isn't in your profile, and the agent asks you for what it lacks ([ADR 010](docs/adr/010-prepare-agent.md)).
- **Your AI key stays yours** _(planned)_. It is kept in your browser, sent per run and never stored ([ADR 006](docs/adr/006-keys-in-browser.md)).
- **You press Submit** _(planned)_. The extension fills the form in your own tab. Jobfily never submits for you and never gets past bot checks ([ADR 007](docs/adr/007-user-presses-submit.md)).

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

## How it's built

| Part     | Stack                                                            |
| -------- | ---------------------------------------------------------------- |
| API      | NestJS 11, TypeScript (strict), zod                              |
| Worker   | the same codebase as a second process, pg-boss queue in Postgres |
| Database | Postgres 16, Kysely with plain SQL migrations                    |
| Web      | React 19, Vite                                                   |
| Agent    | LangGraph, with checkpoints in Postgres _(planned)_              |
| Tests    | Vitest, Testcontainers, Playwright, Stryker                      |

- **Clean architecture.** Each module has `domain → application (ports) → infrastructure (adapters) → interface` layers. The layer rules are lint errors, and a test proves they catch violations. See [docs/architecture.md](docs/architecture.md).
- **Test-driven.** A failing test lands before the code, and every bug fix comes with a test that failed first.
- **No fakes of our own code.** Integration tests run on real Postgres in Testcontainers, with a fresh database per file. Job boards and AI providers are replaced only by recorded real responses. See [docs/testing.md](docs/testing.md).
- **Evals before code.** Every quality target is written down and labelled before the code exists. The labels are split into a tune set and a hidden set kept outside the repo. See [docs/evals.md](docs/evals.md).
- **Security.**
  - The database refuses bad data: `CHECK` lists, partial unique indexes, triggers.
  - The HTTP client talks only to allow-listed job board hosts.
  - Parsing runs in linear time with size caps on untrusted text.
  - Config errors name the variable, never its value.
  - CI runs gitleaks, with pinned actions and read-only permissions.

## Project layout

```
apps/api         NestJS api + worker (src/modules/<context>/{domain,application,infrastructure,interface})
apps/web         React app
apps/extension   Chrome extension (planned)
packages/shared  zod schemas shared by api, web and extension
e2e              Playwright tests
evals            labelled tune sets and labelling rules
docs             architecture, data model, evals, testing, decision records (docs/adr)
```

## Tests and evals

```sh
pnpm lint && pnpm typecheck
pnpm test:unit
pnpm test:integration                     # needs Docker
pnpm test:e2e
pnpm --filter @jobfily/api test:mutation  # Stryker, break threshold 80%
pnpm eval tagger                          # or: pnpm eval dedup
```

## Roadmap

- [x] Walking skeleton: api and worker from one build, migrations, queue round trip, web shell, end-to-end test
- [x] Job board readers for Greenhouse, Ashby, Lever and Workable, with a guarded HTTP client
- [x] Catalog tables, fixed skill positions, daily fetch that writes only changes
- [x] Eval runner with tune and hidden splits; labelled tagger and dedup sets
- [ ] Tagger meeting its targets on the hidden set (in progress)
- [ ] One job per opening across boards
- [ ] Sign-in and a ranked shortlist (p95 < 500 ms)
- [ ] Tracker: saved, applied, stages
- [ ] Profile, answer bank, keys in the browser
- [ ] Prepare agent
- [ ] Chrome extension
- [ ] MCP server
- [ ] Load tests, deletion tests, deploy

## Contributing

Issues and pull requests are welcome. Please read [CLAUDE.md](CLAUDE.md) first: it holds the architecture rules, the test rules and the working conventions, for people and coding agents alike. Run `pnpm lint`, `pnpm typecheck` and the unit and integration tests before opening a PR.

## License

[MIT](LICENSE)
