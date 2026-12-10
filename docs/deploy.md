# Deploying Jobfily

One Hetzner server runs Caddy, the api and the worker with Docker Compose; the database is Neon in Frankfurt (ADR 002). Why it is built this way is [ADR 015](adr/015-images-caddy-compose.md). To deploy on Render from the Blueprint instead, see [deploy-render.md](deploy-render.md). Everything below uses the placeholder domain `jobfily.example`.

```
Internet ─► :443 Caddy (deploy/Caddyfile: HTTPS, headers, the built web app)
                │  /api/*  (prefix removed), /.well-known/oauth-*
                ▼
              api :3000 ──┐
              worker ─────┼──► Neon Postgres (Frankfurt, TLS): data and the pg-boss queue
              migrate ────┘    (runs once per deploy, before the api and the worker start)
```

## Before you start

- A Hetzner Cloud account, a domain whose DNS you control, a Neon account, and a Resend account (sign-in emails).
- Optional: a Google OAuth client for "Continue with Google" (redirect URI `https://jobfily.example/api/auth/google/callback`).
- Not set up by this guide: the catalog AI tagger (`CATALOG_AI_TAGGER=claude-cli`). It needs the Claude Code CLI signed in where the worker runs, and the image does not include it, so it stays `off`.

## 1. Neon

1. Create a project in **AWS Europe Central 1 (Frankfurt)**, Postgres 16. Name the database `jobfily`.
2. On the project's dashboard, open **Connect**, turn **connection pooling off** (direct connections; the app keeps its own small pools), and copy the connection string. It ends in `?sslmode=require`; keep that.
3. Look at the project's history retention (point-in-time restore window) and set it to what your plan allows. That window is your backup (step 9).

## 2. The server

1. Create a server in a German location (Falkenstein or Nuremberg, next to Frankfurt) with a current Ubuntu LTS. Add your **SSH public key** when creating it, so no root password is ever set.
2. Create a **Hetzner Cloud firewall** for it with inbound rules only for TCP 22, TCP 80, TCP 443 and UDP 443 (HTTP/3). Port 80 must stay open: Caddy uses it to get certificates and to redirect to https.
3. Log in as root once and harden SSH:

   ```sh
   adduser --disabled-password --gecos "" deploy
   mkdir -p /home/deploy/.ssh && cp /root/.ssh/authorized_keys /home/deploy/.ssh/
   chown -R deploy:deploy /home/deploy/.ssh && chmod 700 /home/deploy/.ssh
   usermod -aG sudo deploy && passwd deploy   # a sudo password; SSH still takes keys only

   # Keys only, no root login:
   printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin no\n' \
     > /etc/ssh/sshd_config.d/10-hardening.conf
   systemctl reload ssh
   ```

   Check that `ssh deploy@<server>` works in a second terminal before closing the first.

4. Turn on automatic security updates:

   ```sh
   apt-get update && apt-get install -y unattended-upgrades
   dpkg-reconfigure --priority=low unattended-upgrades
   ```

5. Install Docker Engine and its Compose plugin from Docker's own apt repository, following [docs.docker.com/engine/install/ubuntu](https://docs.docker.com/engine/install/ubuntu/). Add `deploy` to the `docker` group (`usermod -aG docker deploy`); that group can do anything root can, so keep the account's key safe.

## 3. DNS

Point `jobfily.example` at the server: an `A` record with its IPv4 address and an `AAAA` record with its IPv6 address. Caddy asks for the certificate on its first start, so the records must resolve before step 6.

## 3b. Resend (sign-in emails)

Sign-in links are emailed through Resend's HTTP API (ADR 009). With `NODE_ENV=production` the api refuses to start until `MAIL_SENDER=resend`, `RESEND_API_KEY` and `MAIL_FROM` are all set, and names the ones missing.

1. In Resend, add your domain, or a subdomain kept for mail (for example `mail.jobfily.example`).
2. Add the DNS records Resend lists for it at your DNS provider, and wait until Resend shows the domain as verified. It sends from a domain only once it is verified.
3. Keep **click tracking and open tracking off** for the domain. Click tracking rewrites every link to pass through Resend, and a sign-in link must go straight to the app; open tracking adds an image. The email Jobfily sends has no images or tracking of its own.
4. Create an API key that can only send email (from that domain, if Resend lets you limit it). Copy it once; it goes into `RESEND_API_KEY` in step 5.
5. `MAIL_FROM` is an address on the verified domain, with a name if you like: `Jobfily <sign-in@mail.jobfily.example>`.

The api logs each send as `sign-in email sent to a mailbox at <domain>, resend id <id>`, never the link, the key or the full address; look the id up in Resend's dashboard. A send Resend refuses or does not answer in 10 seconds is logged with its status and the user sees "Could not send the link".

## 4. The code

As `deploy`:

```sh
sudo mkdir -p /opt/jobfily && sudo chown deploy:deploy /opt/jobfily
git clone https://github.com/<your-fork>/jobfily.git /opt/jobfily
cd /opt/jobfily && git checkout <release tag>
```

## 5. The env file

```sh
cd /opt/jobfily/deploy
cp .env.production.example .env
chmod 600 .env
```

Fill in `DATABASE_URL` (Neon's string from step 1), `PUBLIC_BASE_URL=https://jobfily.example`, `RESEND_API_KEY` and `MAIL_FROM` (step 3b; `MAIL_SENDER=resend` is already set), and Google's two settings if you use it. Leave `NODE_ENV=production`, `TRUST_PROXY_HOPS=1` and `CATALOG_AI_TAGGER=off`, and leave `PING_ROUTE` unset. The file is ignored by git; keep a copy in a password manager.

The privacy page names the hosting provider and region and the mail provider that sends sign-in links, and the footer links the source code. Set them in the same file before you build: `VITE_HOSTING` (for example `Hetzner, Germany; database: Neon, Frankfurt (EU)`), `VITE_MAIL_PROVIDER` (`Resend`), `VITE_PRIVACY_CONTACT` and `VITE_SOURCE_CODE_URL` (your repository's https address). Compose passes them to the web image's build, so rebuild after changing one. Until they are set, the page says they are filled in at deploy, the contact is `privacy@jobfily.example`, and no source code link is shown.

## 6. First deploy

```sh
cd /opt/jobfily/deploy
docker compose up -d --build
docker compose ps
```

Compose reads `deploy/.env` twice: for `PUBLIC_BASE_URL`, which becomes Caddy's site address, and as the containers' environment (`env_file`). Run `docker compose` from `deploy/`, so it finds the file. Compose builds both images on the server, runs `migrate` (it must exit 0), then starts the api and the worker, and Caddy once the api is healthy.

Check it:

```sh
curl -s https://jobfily.example/api/health          # {"status":"ok","database":"up",...}
docker compose exec worker jobfily worker-health      # worker live with N job loops
curl -sI https://jobfily.example/ | grep -i strict-transport
```

The worker's health check passes from its first heartbeat, about 30 seconds after it starts.

### Load the boards

A new database has no boards, so the daily fetch (02:00 UTC) reads nothing until you load a list. The list is a CSV file whose first line is `ats,slug,company` or `ats,slug,company,region`, one board per line:

- `ats` is `greenhouse`, `ashby`, `lever` or `workable`.
- `slug` is the board's name on that site, the part of its URL after the site, such as `examplerobotics` in `boards.greenhouse.io/examplerobotics`. Every site takes letters (either case), digits, hyphens and underscores; Lever and Ashby also take dots (`jobs.lever.co/example.io`). A slug starts with a letter or digit, holds no `..`, and is at most 100 characters.
- `company` is the employer's name, in double quotes if it has a comma.
- `region`, when the header has it, is empty for most boards, or `eu` for a Lever board hosted in the EU: one whose page is on `jobs.eu.lever.co`, which is read from `api.eu.lever.co`. Lever's main host does not know those boards. `eu` on another site is refused.

`apps/api/src/testing/boards-example.csv` shows the shape (made-up boards, for tests only).

Pipe the file into the app image, from `deploy/`:

```sh
docker compose run --rm -T migrate boards import - < /path/to/boards.csv
```

(`-T` gives the container your file as its standard input; the `migrate` service is used only because it is the app image with the env file, and it runs `boards`, not a migration.) It prints each refused line with its number and reason (an unknown ats, a slug that is not that site's shape, an empty company, a region the site has no host for, a board listed twice), loads the rest, and ends with a count: `boards import: 12000 boards read, 11990 added, 0 already there, 10 lines refused`. The exit status is 0 when every line loaded, 1 when some were refused, 2 when nothing was read. New boards are `active`, so the next daily fetch reads them; a company already stored under the exact same name is reused. Running it again adds nothing, and it never changes, deactivates or deletes a board already stored, so loading a longer list later is safe. That includes its region: a Lever board first loaded without `eu` stays on the main host when a later list says `eu`; change that one row in the database (`update boards set region = 'eu' where ats = 'lever' and slug = '…'`).

In development the same command is `pnpm boards-import <file>`.

**How long the daily fetch takes.** One worker fetches boards one at a time, at most one request a second to each job site's host, and takes the next board as soon as one is done while boards wait. A timed local run in the real worker against a stand-in board host (300 boards of 25 postings, 300 ms a reply, `pnpm --filter @jobfily/api bench-daily-fetch`) took 1.4 s a board on the first load (every posting new) and 1.1 s a board after that (the one-request-a-second pace per host is the floor); queueing 12,000 boards took 8.5 s. For 12,000 boards that is about 4.6 hours for the first load and 3.7 hours a day after, well inside a day; real boards are slower to answer than the stand-in, and the largest (tens of MB) take longer. Without draining, the worker waited its 30 s polling interval after each board, which held it to 2,880 boards a day.

**The worker's daily jobs** (UTC), and why each runs when it does:

| Time  | Job                                       | Reads                                 | Why then                                                                                                                                   |
| ----- | ----------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 02:00 | daily fetch: queues every active board    | `boards`                              | the worker then drains the queue for hours                                                                                                 |
| 04:30 | clean-up of expired rows                  | sign-in, session and MCP tables only  | it reads no catalog table, so it can run while the fetch does                                                                              |
| 12:00 | title-word weights for the shortlist sort | the open jobs' titles the fetch wrote | 10 hours after the fetch starts, over twice the first load's measured time; weighed mid-fetch they would come from half of today's catalog |

The AI tagger, when it is on, works its queue as the fetch adds to it; postings over the day's spend cap wait until 00:00 UTC. At the measured 1.4 s a board, the fetch would reach 12:00 again at about 25,000 boards (32,000 at 1.1 s); if the log's last board fetch of a day comes after 12:00, move `TITLE_WEIGHTS_CRON` (`modules/shortlist/application/refresh-title-word-weights.ts`) later. In development, `pnpm title-weights` weighs them at once.

## 7. Updating

```sh
cd /opt/jobfily && git fetch --tags && git checkout <new tag>
cd deploy
docker compose build
docker compose run --rm migrate
docker compose up -d
```

Build and migrate first, while the running api and worker are left alone: if a migration fails, its transaction is rolled back, the old containers keep serving, and the error is in the output. (A plain `up -d --build` also migrates first, but it stops the old api and worker before it knows whether the migration worked, so a failure leaves the site down.) For the moments between the migration and the restart, the old code runs on the new schema, so a migration must not remove or rename what the running release still uses: add first, remove in a later release. The api is down for the few seconds its container restarts.

## 8. Rolling back

- **No new migrations in the release:** check out the previous tag and run the same `up -d --build`.
- **The release added migrations:** undo them while the new code is still checked out (only it has their `down` files), one per migration added, then go back:

  ```sh
  docker compose run --rm migrate migrate down
  git checkout <previous tag>
  docker compose up -d --build
  ```

- **Data went wrong:** restore from Neon (next step) and point `DATABASE_URL` at the restored branch.

## 9. Backups

Neon keeps the database's history for the retention window you set: restore to any moment in it from the console (**Restore**, or a new branch from a past time), without stopping the app. Before a risky migration, create a branch by hand as a named restore point. Caddy's volumes hold only certificates, which it gets again if lost; the env file is the one thing to keep yourself.

## 10. Logs

```sh
docker compose logs -f api worker
docker compose logs --since 1h caddy
```

The worker logs one line per board fetch, and once a day (04:30 UTC) the clean-up's `expired rows deleted: email_sign_in_tokens N, sessions N, ...`. Each container's log is capped at five files of 10 MB (json-file). Caddy writes its own events but no access log; add a `log` directive to the site block in `deploy/Caddyfile` if you want one. The site's routes and headers are in `deploy/jobfily.caddy`, shared with the Render setup. The api logs MCP tool calls without their arguments (ADR 014).

## Running the same stack locally

`pnpm test:smoke` builds the images, starts `deploy/compose.yml` with `deploy/compose.smoke.yml` (a local Postgres in place of Neon, `NODE_ENV=test` and `MAIL_SENDER=log`, so no test ever calls Resend), checks it through Caddy at `https://localhost:<port>` and removes it again. `SMOKE_KEEP=1 pnpm test:smoke` leaves it running.
