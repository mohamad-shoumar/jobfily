# Deploying Joblify on Render

This guide puts Joblify on [Render](https://render.com) from the Blueprint in the repo, `render.yaml`. Why it is built this way is [ADR 017](adr/017-render.md). To run Joblify on your own server with Docker Compose instead, see [deploy.md](deploy.md). Everything below uses the placeholder domain `jobfily.example`.

```
Visitor ─► Cloudflare ─► Render's load balancer (HTTPS ends here)
                              │ http, to PORT
                              ▼
            jobfily-web: one container
              Caddy :PORT  (routes, headers, the built web app; deploy/Caddyfile.render)
                │ /api/* (prefix removed), /.well-known/oauth-*
                ▼
              api 127.0.0.1:3000 ──┐
                                   ├──► jobfily-db: Render Postgres 16, private network only
            jobfily-worker ────────┘     (data and the pg-boss queue)
            pre-deploy: jobfily migrate up, on both services, before each new build goes live
```

What the Blueprint creates, all in Frankfurt:

| Name             | What                             | Plan                                         |
| ---------------- | -------------------------------- | -------------------------------------------- |
| `jobfily-web`    | Docker web service               | Starter (0.5 CPU, 512 MB)                    |
| `jobfily-worker` | Docker background worker         | Starter (0.5 CPU, 512 MB)                    |
| `jobfily-db`     | Render Postgres 16               | Basic-1gb (0.5 CPU, 1 GB), no outside access |
| `jobfily-shared` | Environment group, both services | –                                            |

All three are on paid plans: the pre-deploy command, SSH and backups need them.

## Before you start

- A Render account, and your copy (fork) of the Joblify repository on GitHub.
- A domain whose DNS you control.
- A [Resend](https://resend.com) account, for the sign-in emails.
- Optional: a Google OAuth client, for "Continue with Google".
- Your list of job boards, as a CSV file (step 7).
- Docker on your computer, for loading the boards list (step 7).

The servers never call a model: the catalog AI tagger needs the Claude Code CLI signed in, which the image does not include, so `CATALOG_AI_TAGGER` stays `off`. New postings get the code rules' tags, and you can have the model read them from your own computer (step 12).

## 1. Resend (sign-in emails)

Do this first: the api refuses to start in production without a mail sender, and Resend sends only from a verified domain.

1. In Resend, add your domain, or a subdomain kept for mail, such as `mail.jobfily.example`.
2. Add the DNS records Resend lists for it at your DNS provider (usually an MX record and TXT records for SPF and DKIM), and wait until Resend shows the domain as verified.
3. Keep **click tracking and open tracking off** for the domain. Click tracking would send every sign-in link through Resend; open tracking adds an image.
4. Create an API key that can only send email (from that domain, if Resend lets you limit it). Copy it once; you paste it in step 3.

## 2. Google sign-in (optional)

In the Google Cloud console, create an OAuth client of type "Web application" with this authorized redirect URI:

```
https://jobfily.example/api/auth/google/callback
```

Keep its client ID and client secret for step 3. Without them, Google sign-in is off and email sign-in still works.

## 3. Create the Blueprint

1. In the Render Dashboard, connect your GitHub account and give Render access to your Joblify repository.
2. Click **New > Blueprint** and **Connect** next to the repository.
3. Give the Blueprint a name, pick the branch to deploy, and leave **Blueprint Path** empty (Render then reads `render.yaml` at the root).
4. Render asks for the values the file leaves out (`sync: false`). It asks only now, when the services are created; later you change them on the service's **Environment** page.

   | Key                    | What to type                                                                                         |
   | ---------------------- | ---------------------------------------------------------------------------------------------------- |
   | `PUBLIC_BASE_URL`      | `https://jobfily.example`: your domain, https, no path or trailing slash                             |
   | `RESEND_API_KEY`       | the key from step 1                                                                                  |
   | `MAIL_FROM`            | an address on the verified domain, with a name if you like: `Joblify <sign-in@mail.jobfily.example>` |
   | `GOOGLE_CLIENT_ID`     | from step 2, or leave empty                                                                          |
   | `GOOGLE_CLIENT_SECRET` | from step 2, or leave empty (both or neither)                                                        |
   | `OWNER_EMAILS`         | the email you sign in with, to see the site stats at `/stats`; several separated by commas; or empty |

   All six belong to `jobfily-web`. The worker reads none of them. Render also asks for `VITE_EXTENSION_STORE_ID` and `VITE_EXTENSION_STORE_URL`: leave both empty until the extension is in the Chrome Web Store ([below](#chrome-web-store)).

5. Click **Apply**. Render creates the database, the environment group and both services, builds the image for each service, runs `jobfily migrate up` before each one starts, and then starts them.

`PUBLIC_BASE_URL` must be the address people will use. Sign-in links, Google's redirect and the OAuth issuer all point there, and the api refuses a change request from any other origin. The service's `onrender.com` address shows the app, but signing in works only at `PUBLIC_BASE_URL`.

`OWNER_EMAILS` says who sees the site stats (`/stats`: sign-ups, connections, Autofill, tracker stages and open jobs, counts only); for anyone else the page and its api route do not exist. On a Blueprint created before this setting, Render does not ask for it: open `jobfily-web`, **Environment**, add `OWNER_EMAILS` with your sign-in email, and **Save and deploy** (the api reads it at start, nothing is rebuilt). Then sign in with that email: the account page links **Site stats**. A value that is not a list of emails stops the api at start, and the log names `OWNER_EMAILS` (never the value).

## 4. Your domain

1. Open `jobfily-web`, **Settings**, **Custom Domains**, and add `jobfily.example`. Render adds `www.jobfily.example` too, and redirects it to `jobfily.example`.
2. At your DNS provider, add the records Render shows next to each domain (for the root domain usually an `A` record; for `www` a `CNAME` to the service's `onrender.com` address). **Remove any `AAAA` records** for these names while you set them up.
3. If your domain has `CAA` records, allow Render's certificate authorities: `letsencrypt.org` and `pki.goog`.
4. Click **Verify**. Once it passes, Render gets the certificate and renews it; http is redirected to https.

## 5. What the privacy page says

The privacy page names the hosting provider and region, and who sends the sign-in emails; the footer and the sign-in page link the source code. These are built into the web app (`apps/web/src/site.ts`), from build-time values. `render.yaml` already sets two of them for this setup:

- `VITE_HOSTING` = `Render, Frankfurt (EU)`
- `VITE_MAIL_PROVIDER` = `Resend`

Add the other two on `jobfily-web`, **Environment**, then **Save, rebuild, and deploy**:

- `VITE_PRIVACY_CONTACT`: the address for privacy and account questions, such as `privacy@jobfily.example`. Until it is set, the page shows that placeholder.
- `VITE_SOURCE_CODE_URL`: your repository's https address. Until it is set, no "Source code" link is shown.

Render passes a service's environment variables to the Docker build as build arguments. The Dockerfile reads only these four and the two for the [Chrome Web Store](#chrome-web-store) (and none of your secrets).

## 6. First checks

```sh
curl -s https://jobfily.example/api/health
# {"status":"ok","database":"up",...}

curl -s https://jobfily.example/.well-known/oauth-authorization-server
# "issuer":"https://jobfily.example", and every endpoint under https://jobfily.example/api/oauth/

curl -si -X POST https://jobfily.example/api/mcp | grep -i www-authenticate
# Bearer resource_metadata="https://jobfily.example/.well-known/oauth-protected-resource/api/mcp", ...

curl -sI https://jobfily.example/ | grep -iE 'content-security-policy|strict-transport|cache-control'
```

Then sign in with your email in a browser: the link must arrive and open on `https://jobfily.example`.

The worker: open `jobfily-worker`, **Shell**, and run `jobfily worker-health`. About 30 seconds after it starts it says `worker live with N job loops`.

Render's own edge may add headers of its own to every answer (for example `server` or `cf-ray`); the security headers above come from Caddy and must each appear once.

### Check the client IP

The sign-in and `/oauth/authorize` limits count requests per visitor's IP address. Caddy works that address out from the headers Render's proxies add (ADR 017): from a private address it believes `CF-Connecting-IP`, which Cloudflare sets in front of Render; without it, the first address that is not private in `X-Forwarded-For`, read from the right. The api then gets that one address (`TRUST_PROXY_HOPS=1`). Render documents the `X-Forwarded-For` chain but not each hop, so check it after the first deploy, and again if limits ever look wrong.

From your computer, send 21 authorization requests, each pretending to come from another address:

```sh
for i in $(seq 1 21); do
  curl -s -o /dev/null -w '%{http_code}\n' \
    -H "X-Forwarded-For: 198.51.100.$i" -H "CF-Connecting-IP: 198.51.100.$i" \
    'https://jobfily.example/api/oauth/authorize?client_id=ip-check'
done
```

- **The 21st answer must be `429`**, the first 20 something else. If none is `429`, the made-up addresses were believed: a visitor can dodge the limits. Stop and look at the chain (below).
- **Then, within the same minute, from another network** (a phone on mobile data, not your Wi-Fi), open `https://jobfily.example/api/oauth/authorize?client_id=ip-check`. It must **not** be `429`. If it is, every visitor shares one count: the limits are too coarse (not a safety problem, but people would block each other).

This uses up your own address's 20 authorization requests for a minute; connecting an assistant from it works again after that.

To see the chain itself, add a log line for one deploy: in `deploy/Caddyfile.render`, put `log` inside the `:{$PORT}` block, deploy, make one request, and read `client_ip` and the request headers in `jobfily-web`'s logs (Caddy leaves cookies and the `Authorization` header out of its log). Then remove the line and deploy again.

## 7. Load the boards

A new database has no boards, so the daily fetch (02:00 UTC) reads nothing until you load a list. The file's format is in [deploy.md](deploy.md#load-the-boards): a first line `ats,slug,company` (optionally `,region`), one board per line.

The database accepts no connection from the internet (`ipAllowList: []` in `render.yaml`). To load the list from your computer, open it to your own address for a few minutes, then close it again:

1. Find your computer's public IPv4 address (your router shows it, or any "what is my IP" page).
2. Open `jobfily-db`, **Info**, **Networking**, and add `<your address>/32` with a description such as `boards import`. Only this one address is let in, and it still needs the password.
3. On the same page, copy the **External Database URL**.
4. In your checkout of the repository, build the app image and pipe the file into it, with `?sslmode=verify-full` added to the end of the URL:

   ```sh
   docker build --target app -t jobfily-app .
   docker run --rm -i -e DATABASE_URL='<external URL>?sslmode=verify-full' \
     jobfily-app boards import - < /path/to/boards.csv
   ```

   The connection is encrypted and the server's certificate is checked. If it fails with a certificate error, do not turn the check off; remove the entry (next step) and ask Render support which certificate the external address uses.

5. **Remove the entry** from **Networking** again, so the list is empty. (The next Blueprint sync, after a change to `render.yaml`, would also set it back to empty, but do not wait for that.)

The import prints each refused line with its number and reason, loads the rest, and ends with a count such as `boards import: 12000 boards read, 11990 added, 0 already there, 10 lines refused`. Running it again adds nothing and never changes a board already stored, so loading a longer list later is safe.

## 8. Updating

Push to the branch the Blueprint deploys. Once the commit's GitHub checks pass, Render builds both services, runs `jobfily migrate up` for each in a separate instance, and only then moves traffic to the new build, after its health check (`/api/health`) passes. If a migration fails, the deploy fails, its transaction is rolled back, and the running build keeps serving; the error is in the deploy's log. Changes only to `docs/`, Markdown files or `evals/` do not deploy.

The two services deploy on their own, and both run the migration; whichever runs second waits for the first and then has nothing to do. Between the migration and the switch, the old code runs on the new schema, so a migration must not remove or rename what the running release still uses: add first, remove in a later release.

A change to `render.yaml` is applied to the services and the database on the next Blueprint sync; values you set by hand that the file also sets are overwritten then.

### To the release with the tracker, work history and Autofill

It adds migrations 0017 to 0022 and needs no new setting on either service.

1. **Recovery**, **Create export** on `jobfily-db`, and download it: the way back to today's data (step 10).
2. Check that `VITE_SOURCE_CODE_URL` is set on `jobfily-web` (step 5): the Autofill dialog then shows the `git clone` line of its install steps.
3. Push. Both services must deploy: the worker closes Applied cards with no reply at 05:00 UTC.
4. Check the deploy's log for `migrate up: done`, then sign in, save a job and open the Tracker.
5. Build the extension for your address, load it, connect it, and fill one form without submitting it: the steps are in the web app, under **Autofill** on any job ([README](../README.md#the-browser-extension)). It is built on each user's computer, not by Render, and only for the address it was built with.

Assistants connected before keep working, with the shortlist tools only; for the new tools, users disconnect the assistant on the account page and add Joblify to it again. The migrations change no existing row.

## 9. Rolling back

- **No new migrations in the bad release:** open the service, **Deploys**, and click **Rollback** on the last good deploy. Do it for both services. A rollback from the dashboard turns off automatic deploys for that service; turn them back on in **Settings** once the fix is pushed.
- **The bad release added migrations:** leave the database as it is, and deploy the previous commit without the pre-deploy command, as below. Migrations only add (step 8), so the previous build runs on the newer schema. Do not use **Rollback** here: it runs the old deploy's own `jobfily migrate up`, which refuses a database with migrations it does not know. `jobfily migrate down` deletes the new tables with all that users saved in them: it is the last choice, never the first. The steps are below.
- **Data went wrong:** restore the database (next step).

### Back from the release with the tracker, work history and Autofill

Best is a fix pushed on top. When that cannot wait, there are two ways.

**Keep the data (the safe way).** The previous api and worker run on the new tables and do not use them, so users' trackers, work histories and saved answers wait in the database for the next release:

1. On both services, clear **Pre-Deploy Command** in **Settings**, and change nothing in the database.
2. On both services, use **Manual Deploy**, **Deploy a specific commit** with the previous release's commit. This also turns off automatic deploys for the service. Do not use **Rollback**: [Render runs the pre-deploy command of the deploy you go back to](https://render.com/docs/rollbacks), whatever **Settings** says now, and the previous build's `jobfily migrate up` stops at `previously executed migration 0017_applications is missing`. If that happened, nothing is lost and the running build keeps serving: go on from step 1.
3. Before the next release, put the command back (`jobfily migrate up`, as in `render.yaml`) and turn automatic deploys on again.

Meanwhile the previous account page cannot show the list of connections of a user who connected the extension, or an assistant with the new permissions; **Log out everywhere** still ends them. A profile with a pay figure over 100 million shows its pay step blank; the figures stay stored unless the user saves that step again.

**Undo the migrations (deletes data).** This deletes every user's tracker, work history, saved answers and fills, the extension's connections and the categories of form questions; assistants keep the shortlist permissions and lose the new ones for good, also after you upgrade again. Only when the new tables themselves are the problem:

1. Create an export of `jobfily-db` and download it.
2. Turn off automatic deploys for both services (**Settings**), or the next push migrates up again.
3. In `jobfily-worker`, **Shell**, while the new build still runs (only it has the `down` files), run `jobfily migrate down` exactly six times (0022, 0021, 0020, 0019, 0018, 0017). Each prints `migrate down: done`; a seventh would undo one of the previous release's. Until step 4 is done, the shortlist, the tracker, the profile's work history and Autofill answer signed-in users with errors.
4. **Rollback** both services to their last deploy before the release.

## 10. Backups

- **Point-in-time recovery:** on a paid database, Render can restore to any moment in the last 3 days (Hobby workspace) or 7 days (Pro or higher), except the last ten minutes. It never overwrites the database: it creates a new one from that moment. Check the new one, then point both services' `DATABASE_URL` at its internal URL (the Blueprint names `jobfily-db`, so update `render.yaml` to the new database's name, or set the URL by hand and keep auto sync off until you do).
- **Exports:** **Recovery**, **Create export** makes a logical backup you can download; Render keeps each for seven days. Make one before a risky migration.
- **Your own copy:** with the allow list opened for your address as in step 7, `pg_dump --dbname='<external URL>?sslmode=verify-full' -n public --no-owner > jobfily.sql`. Close the list again afterwards.

The values you typed in step 3 live only in Render; keep a copy in a password manager.

## 11. Logs

Each service's **Logs** page shows its output:

- `jobfily-web`: the api's lines and Caddy's JSON lines, side by side. The api logs each Autofill report as ids, state and counts, never a question or an answer, and MCP tool calls without their arguments, and each sign-in email as `sign-in email sent to a mailbox at <domain>, resend id <id>`.
- `jobfily-worker`: one line per board fetch, and once a day (04:30 UTC) `expired rows deleted: ...`.
- The deploy's log shows the build and the pre-deploy `migrate up: done`.

Caddy writes no access log; add `log` to the site block in `deploy/Caddyfile.render` if you want one.

## 12. Tag the catalog from your computer (optional)

The daily fetch tags new postings with code rules. `pnpm tag-render` has Claude Haiku read the ones it has not read yet, through the Claude Code CLI on your computer, and stores its checked tags in the deployed database. It opens the database to your address, works, and closes it again.

You need the repository checked out at the deployed commit with `pnpm install` done, the Claude Code CLI signed in (`claude`), and a Render API key (**Account Settings**, **API Keys**) in a file only you can read.

```sh
export RENDER_API_KEY_FILE=/path/to/render-api-key   # or RENDER_API_KEY
export CATALOG_AI_DAILY_USD=1                        # the most a UTC day may cost, API list price

pnpm tag-render status              # the allow list as it is; changes nothing
pnpm tag-render --dry-run           # how many postings wait, and what reading them would cost
pnpm tag-render --limit 300         # read at most 300, newest first
```

- **Days and speed:** `--days N` looks back N days instead of 30. `CATALOG_AI_CONCURRENCY` (2) is how many postings are read at once; with 4, 40 postings took about a minute.
- **The daily cap** is counted in the deployed database, so two runs on one day share it. Costs are what the CLI reports at API list price, even when your plan covers the calls.
- **Stopping:** Ctrl-C finishes the postings being read, then closes the database. Run the command again to go on: only postings the model has not read are picked.
- **What it opens:** it adds `<your address>/32`, described as `jobfily tag-render, temporary`, next to what is on the allow list, and takes only that entry out again, also when the tagging fails. `--dry-run` opens the database too, since it has to count.
- **If it was killed** (`kill -9`, a power cut), the entry stays. The next run refuses to start and says so; run `pnpm tag-render close`, from any computer, or remove the entry under **Info**, **Networking**. The postings being read at that moment stay charged their reserved $0.005 each.
- **What it never prints:** the API key, and the database's address or password. They are not in any command's arguments either.
- **Another database name:** set `RENDER_DATABASE` to its name or ID (`jobfily-db` unless set).

The deployed worker is not involved: the command fetches each board that has waiting postings and tags them itself, so nothing is queued that a worker with the tagger off could take.

## Chrome Web Store

Until the extension is in the Chrome Web Store, the Autofill dialog has the steps to build it from source. To publish it there, unlisted (anyone with the link can install it; it is not in search):

1. Build the zip for your address, from the release you deploy (the version rule is in [apps/extension/README.md](../apps/extension/README.md#the-chrome-web-store-build)):

   ```sh
   JOBFILY_STORE=1 JOBFILY_ORIGIN=https://jobfily.example pnpm --filter @jobfily/extension build
   ```

2. In the [Chrome Web Store developer dashboard](https://chrome.google.com/webstore/devconsole), click **New item** and upload `apps/extension/dist-store/joblify-extension-<version>.zip`. Fill in the listing and the **Privacy** tab (its privacy policy link is your `https://jobfily.example/privacy`), choose **Unlisted** under **Distribution**, and submit it for review.
3. Copy the item's id (32 letters from a to p, shown with the item in the dashboard and as the last part of its store page's address) and the store page's address. On `jobfily-web`, **Environment**, set:
   - `VITE_EXTENSION_STORE_ID`: the id. The web app talks to that copy first, then to one built from source; the api lets it in.
   - `VITE_EXTENSION_STORE_URL`: the store page's address, starting `https://chromewebstore.google.com/detail/`. The Autofill dialog then shows **Add to Chrome**, with the build steps folded under it.
4. **Save, rebuild, and deploy.** Both are built into the web app, so they take effect only with a new build. The worker needs neither.

You can set both before the review ends: the page then links an item that is not yet installable, so set them when it is approved if you prefer. To update the extension, raise its version, build the zip again and click **Upload new package** on the item's **Package** page: the id and the address stay the same, and installed copies update themselves. Copies built from source keep working next to it.

## How this differs from Docker Compose

|                   | Docker Compose ([deploy.md](deploy.md)) | Render (this guide)                                |
| ----------------- | --------------------------------------- | -------------------------------------------------- |
| HTTPS             | Caddy, automatic certificates           | Render                                             |
| Caddy and the api | two containers                          | one container, `deploy/render-start.sh`            |
| Caddy's config    | `deploy/Caddyfile`                      | `deploy/Caddyfile.render`                          |
| Routes, headers   | `deploy/jobfily.caddy`, shared          | the same file                                      |
| Image             | `--target app` and `--target web`       | the Dockerfile's last stage, `render`              |
| Migrations        | `docker compose run --rm migrate`       | each service's pre-deploy command                  |
| Database          | Neon, over TLS                          | Render Postgres, private network                   |
| Client IP         | the address Caddy is reached from       | `CF-Connecting-IP` from Render's private addresses |

## Running the Render image locally

`pnpm test:render-smoke` builds the Dockerfile's default stage, runs it the way `render.yaml` does against a local Postgres (both pre-deploy migrations at once, the web service with `PORT=10000`, the worker), puts a stand-in for Render's proxies in front, checks everything through Caddy and removes it all again. `RENDER_SMOKE_KEEP=1 pnpm test:render-smoke` leaves it running.
