# Architecture

## The parts

```
Job boards: Greenhouse, Ashby, Lever, Workable
      │ daily fetch, polite pace                                            [worker]
      ▼
Fetcher ──► Tagger: code rules, then a low-cost model; every tag quotes the posting,
            and code checks each quote ─────────────────────────────────────► Postgres: jobs
                                                                                 ▲
Web app (React) ──► API (NestJS) ── shortlist = one query over the tags ─────────┤
                     │              tracker, prepared answers with copy buttons  │
                     │                                                           │
User's Claude / ──► MCP server (OAuth) ── search jobs, read postings, profile ───┘
ChatGPT              │                     get_prepare_context
(their own plan)     └─ submit_prepared ──► fact check (code) ──► prepared application
                                            (each line + its source)
The user fills the form (copy buttons, or their own browser agent) and presses Submit.
```

AI runs in three places (ADR 012): our low-cost model tags each job once for everyone; the user's own Claude or ChatGPT does the personal work through the MCP server; and the server's fact check decides what is kept, whichever model wrote it (ADR 010).

One NestJS codebase runs as two processes: `api` serves HTTP and MCP, `worker` runs the queue (ADR 001). Both use one Postgres, which also holds the queue (ADR 003). Parts marked as planned in the README are not built yet.

## Code layout

`apps/api/src/modules/<context>/` has four layers. Dependencies point inward only, and CI enforces this (`eslint.config.js`, `src/architecture.spec.ts`).

| Layer             | Holds                                                                                     | May import                             |
| ----------------- | ----------------------------------------------------------------------------------------- | -------------------------------------- |
| `domain/`         | pure rules and types: tagger, dedup key, skill bits                                       | only `domain/` and `src/shared/`       |
| `application/`    | use cases, plus the **ports** (interfaces) they need                                      | `domain/`, `shared/`                   |
| `infrastructure/` | adapters that fill ports: Kysely repositories, pg-boss, board HTTP clients, LLM providers | `application/`, `domain/`, `database/` |
| `interface/`      | NestJS controllers, queue handlers, `*.module.ts` wiring                                  | everything                             |

- Domain and application code can't touch the network, the file system, `process`, or the wall clock. Time comes from a `Clock` port.
- A use case is a plain class that takes its ports in the constructor; the Nest module wires it with `useFactory`.
- Contexts: `platform` (health, queue), `catalog` (boards, postings, jobs, tagger), and, planned, `identity`, `shortlist`, `tracker`, `profile`, `prepare`, `mcp`.

## Domain

| Thing                | What it is                                   | Rules                                                                                                                                                        |
| -------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Company              | an employer                                  | can exist before its board is found                                                                                                                          |
| Board                | one company's page on one job site           | a company can have several; states: candidate → active → dead                                                                                                |
| Posting              | one listing seen on a board                  | non-developer postings keep only a small row (id, link, hash, verdict) so they are not judged again                                                          |
| Job                  | one opening at one company                   | facts stored once and shared by all users; each fact keeps the words it came from, or "not stated"; the same opening on two boards is one job; open → closed |
| User, Filters        | a person, and what they are looking for      | role, level, countries, arrangement, visa, years, stack                                                                                                      |
| Profile              | facts from the user's CV                     | the only source of facts for anything Jobfily writes                                                                                                         |
| Shortlist            | jobs whose facts pass the user's filters     | computed on each visit, never stored; each job carries its reason                                                                                            |
| Prepared application | tailored CV and answers for one job          | each line points to the profile fact it uses; waiting for input → ready                                                                                      |
| Answer bank          | answers the user approved ("Notice period?") | reused when a later form asks the same thing, even reworded                                                                                                  |
| Application          | where a job stands for the user              | saved → applied → interview → offer, or rejected; no reply in 30 days → rejected; every Applied records how it was confirmed                                 |

A changed posting stays the same job: its facts are read again, and a user who already prepared it sees a "posting changed" flag.

## Product rules

- **No API keys.** Users never paste a key (ADR 006). The catalog's AI is ours; personal AI runs on the user's own Claude or ChatGPT plan.
- **The user submits.** No server-side submission, no getting past bot checks, no browser extension in the first version (ADR 007).

Decision records: [`adr/`](adr/).
