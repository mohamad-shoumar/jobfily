# ADR 015: Deploying with two images, Caddy and Docker Compose

**Status:** accepted, 2026-12-04; updated 2026-12-06 (Resend as the mail sender, `boards import`); updated 2026-12-10 (the site's routes and headers moved to `deploy/jobfily.caddy`, shared with the Render setup; the Dockerfile's default stage is now Render's, ADR 017)

**Context:** ADR 002 puts the api and the worker on one small Hetzner server and the database on Neon. ADR 001 runs one codebase as two processes. Something has to build the code into something a server runs, apply migrations before new code starts, serve the web app and the api under one https origin (the session cookie is first-party, and MCP clients look for the OAuth metadata at the origin's root, ADR 009 and ADR 014), and set the browser security headers. Deploying must be a short list of commands that has been proven before a server exists.

**Options:**

- How the code reaches the server: one image per process; **one image started with different commands**; no images (Node and pnpm on the host).
- In front: nginx; Traefik; **Caddy**.
- How the containers are run: Kubernetes (k3s); Docker Swarm; systemd units; **Docker Compose**.
- Where images come from: a registry, built in CI and pulled by the server; **built on the server from a checkout of the repo**.
- Security headers: in the api (helmet, or our own middleware); **in the web server**.

**Decision:**

- **One `Dockerfile`, two images.** `app` (the default target) holds the built api, the SQL migrations and production dependencies only, runs as the unprivileged `node` user, and starts `api`, `worker` or `migrate` (`deploy/entrypoint.sh`); it also carries the two health checks (`api-health`, `worker-health`). `web` is Caddy with the built web app and `deploy/Caddyfile`. Both build stages share one install and one build of `packages/shared`, the api and the web app.
- **Base images are Docker Official Images pinned by tag and digest**: `node:26.14.0-trixie-slim@sha256:0266f6c9…` and `caddy:2.11.9@sha256:4851e54a…` (the digest of the multi-platform index, so amd64 and arm64 build the same release). The node 26 image ships npm but not corepack, so the build installs pnpm 9.15.9, the version `package.json` names, with npm. Dependencies come from the lockfile (`--frozen-lockfile`); the runtime's production install reuses the build's store (`--offline`), so it downloads nothing.
- **Migrations are a one-shot container.** The build already emits `dist/database/migrate.cli.js` and copies the SQL files next to it (`build-migrations.int.spec.ts` proves a database migrates from `dist/`). Compose runs `migrate up` first; the api and the worker start only when it exits 0 (`service_completed_successfully`). A failed migration leaves the schema as it was (each run is one transaction, ADR 011). An update runs `migrate` on its own before `up`, so a failure also leaves the old api and worker serving; a plain `up --build` would already have stopped them (checked locally).
- **Caddy** copies the development server's routing (`apps/web/vite.config.ts`): `/api/*` to the api without the prefix; `/.well-known/oauth-authorization-server` and `/.well-known/oauth-protected-resource*` to the api unchanged; everything else is the built web app, with `index.html` for any path that is not a file, since `/sign-in/email` and `/oauth/consent` are client routes. Caddy gets and renews the certificate for the domain (automatic HTTPS), sets `X-Forwarded-For` itself and drops a client's value (no `trusted_proxies`), and the api runs with `TRUST_PROXY_HOPS=1`. Answers from `/api` are written through at once (`flush_interval -1`) and `/api/mcp` is never compressed, so a streamed Streamable HTTP answer is not held back.
- **Security headers are set once, in Caddy**, on every response, the api's and Caddy's own errors included (`header` with `defer` replaces any copy the api set): HSTS (one year, subdomains, no preload), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, a `Permissions-Policy` that turns off sensors, camera, microphone, location, payment and USB, and this CSP:

  ```
  default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self';
  connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
  ```

  No `unsafe-inline` and no `unsafe-eval`: the Vite build has no inline script or style, and the web app sets zod to jitless (`apps/web/src/no-eval.ts`), because zod otherwise tries `new Function` once, which a strict CSP reports as a violation. `frame-ancestors 'none'` keeps every page, the OAuth consent page included, out of other sites' frames (ADR 014). `index.html` is `no-cache`; hashed files under `/assets/` are `immutable` for a year, and a missing one is a 404, never the app page.

- **Docker Compose** (`deploy/compose.yml`): `migrate`, `api`, `worker` and `caddy`; one env file (`deploy/.env`, from `.env.production.example`), which Compose also reads for Caddy's site address; `restart: unless-stopped`; health checks (the api's `/health` with the database up; the worker live in pg-boss's instance registry with its job loops running, `worker-health`); json-file logs capped at 5 × 10 MB per container; read-only root file systems for every container, no Linux capabilities (Caddy keeps only binding ports 80 and 443) and `no-new-privileges`. There is no Postgres service: `DATABASE_URL` is Neon's, with `sslmode=require`.
- **Production settings:** `NODE_ENV=production` (also the image's default), `TRUST_PROXY_HOPS=1`, `PING_ROUTE` unset, `CATALOG_AI_TAGGER=off`. The AI tagger needs the Claude Code CLI signed in where the worker runs; the image does not include it, so it is not set up here.
- **Proven by a smoke test** (`pnpm test:smoke`, `e2e/smoke/`, its own CI job): it builds both images, starts `compose.yml` with `compose.smoke.yml` (a local `postgres:16-alpine`, a non-production `NODE_ENV`, nothing kept on disk) and checks everything through Caddy at `https://localhost:<port>`, with a certificate from Caddy's own local CA. That keeps the test on https, so the session cookie is `Secure` and `__Host-` as in production; the browser and the HTTP client skip the certificate check, and one test checks the certificate against Caddy's CA instead. A second Caddy, same image and Caddyfile, sits in front of a stand-in that echoes what it receives, to see the forwarded path, `X-Forwarded-For` and whether a streamed answer is held back, which the real api does not show.

**Consequences:**

- Deploying is checking out a tag, then `build`, `run --rm migrate` and `up -d` with Compose on the server ([deploy.md](../deploy.md)). Between the migration and the restart the old code runs on the new schema, so migrations add first and remove in a later release. Rolling back is checking out the previous tag and running the same command; a migration's `down` is run by hand first when the schema changed.
- Building on the server costs a minute of its CPU per deploy and needs no registry account, credentials or pulls from a private place. The images are rebuilt from the same pinned bases and lockfile each time.
- The api restarts in place, so requests during those seconds fail; one server cannot do better without a second api container and a health-aware switch, which this size does not need.
- **The api needs a real mail sender in production:** it refuses `NODE_ENV=production` unless sign-in links go through Resend (`MAIL_SENDER=resend`, `RESEND_API_KEY`, `MAIL_FROM`; ADR 009). The smoke test checks that refusal (the image exits naming `MAIL_SENDER` with it unset and with the development `log` sender, and naming `MAIL_FROM, RESEND_API_KEY` with Resend chosen but not set up) and runs the stack under `NODE_ENV=test` with `MAIL_SENDER=log`, so it never calls Resend.
- **Boards are loaded from the app image** with `docker compose run --rm -T migrate boards import - < boards.csv` (`deploy/entrypoint.sh`, [deploy.md](../deploy.md)); the smoke test pipes the example list in twice and checks the second run adds nothing.
- The worker's health check reads the queue's registry with one query a minute. Neon already stays awake for the worker's polling (ADR 002), so it adds no awake time.
- Headers live in one file that is not the api: a route the api adds is covered without code, and the api keeps its own small set (`bootstrap.ts`) for anyone who runs it without Caddy.

**Rejected:**

- **nginx:** certificates need certbot and a renewal timer next to it, and the same routing and headers take more configuration; Caddy does HTTPS, HTTP/2 and HTTP/3 with nothing added.
- **Traefik:** configured through container labels; more moving parts than one Caddyfile for one host.
- **A container registry,** built and pushed by CI: an account and a credential on the server for no gain at one server; worth it when there are several servers or builds become slow there.
- **Kubernetes (k3s), Docker Swarm:** a control plane to run and learn for four containers on one machine.
- **helmet in the api:** a new dependency for headers the web server already sets on every response, the static app's included, which the api never serves.
- **Corepack:** not in the node 26 image.
- **One image per process:** the api and the worker are the same code (ADR 001); two images would be built from the same files and could drift.

**Not settled:**

- **Caddy runs as root** inside its container (the official image's default), with every capability dropped but binding ports. Running it as an unprivileged user needs the volumes' ownership set up.
- **HSTS preload** is not requested; it is hard to undo, so it waits until the domain is settled.
- **Zero-downtime deploys** (above).

**Revisit when:** there is a second server, builds on the server get slow, or deploys need no gap.
