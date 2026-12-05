# Deploying Jobfily

One Hetzner server runs Caddy, the api and the worker with Docker Compose; the database is Neon in Frankfurt (ADR 002). Why it is built this way is [ADR 015](adr/015-images-caddy-compose.md). Everything below uses the placeholder domain `jobfily.example`.

```
Internet ─► :443 Caddy (deploy/Caddyfile: HTTPS, headers, the built web app)
                │  /api/*  (prefix removed), /.well-known/oauth-*
                ▼
              api :3000 ──┐
              worker ─────┼──► Neon Postgres (Frankfurt, TLS): data and the pg-boss queue
              migrate ────┘    (runs once per deploy, before the api and the worker start)
```

> **Not ready for production yet:** with `NODE_ENV=production` the api refuses to start until a real mail sender for sign-in links exists (ADR 009); it exits naming `MAIL_SENDER`. Everything else below works today, and the whole stack has been run locally with the same images and compose file (`pnpm test:smoke`).

## Before you start

- A Hetzner Cloud account, a domain whose DNS you control, and a Neon account.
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

Fill in `DATABASE_URL` (Neon's string from step 1), `PUBLIC_BASE_URL=https://jobfily.example`, and Google's two settings if you use it. Leave `NODE_ENV=production`, `TRUST_PROXY_HOPS=1` and `CATALOG_AI_TAGGER=off`, and leave `PING_ROUTE` unset. The file is ignored by git; keep a copy in a password manager.

The privacy page names the hosting provider and region and the mail provider that sends sign-in links. Fill in `HOSTING` and `MAIL_PROVIDER` in `apps/web/src/site.ts` (and the contact address and source code link there, if yours differ) before you build; until then the page says they are filled in at deploy.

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

Each container's log is capped at five files of 10 MB (json-file). Caddy writes its own events but no access log; add a `log` directive to the site in `deploy/Caddyfile` if you want one. The api logs MCP tool calls without their arguments (ADR 014).

## Running the same stack locally

`pnpm test:smoke` builds the images, starts `deploy/compose.yml` with `deploy/compose.smoke.yml` (a local Postgres in place of Neon, `NODE_ENV=test` because there is no mail sender yet), checks it through Caddy at `https://localhost:<port>` and removes it again. `SMOKE_KEEP=1 pnpm test:smoke` leaves it running.
