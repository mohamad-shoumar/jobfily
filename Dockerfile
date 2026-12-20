# Images from one build (ADR 015, ADR 017):
#   app (--target app)        the api, the worker and the migrations: one image, started with `api`,
#                             `worker` or `migrate` (deploy/entrypoint.sh). Docker Compose.
#   web (--target web)        Caddy with the built web app and deploy/Caddyfile. Docker Compose.
#   render (the default, last stage)
#                             the app image plus Caddy, the built web app and deploy/Caddyfile.render,
#                             for Render, which builds a Dockerfile's last stage and cannot choose
#                             another: its web service runs Caddy and the api in one container
#                             (deploy/render-start.sh), its worker runs `jobfily worker`.
#
# Base images are Docker Official Images, pinned by tag and by the digest of their multi-platform
# index, so the same bytes build on amd64 and arm64. Update both together.
ARG NODE_IMAGE=node:26.14.0-trixie-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389
ARG CADDY_IMAGE=caddy:2.11.9@sha256:4851e54a46b206517c574821bb5cc67f170d2156041e9fbc4c9193b45e84a75b

FROM ${NODE_IMAGE} AS build
# The node 26 image has npm but no corepack: install pnpm at the version package.json names.
RUN npm install --global pnpm@9.15.9 && pnpm --version
WORKDIR /repo
# Manifests first, so the dependency layer is reused until the lockfile or a manifest changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY e2e/package.json e2e/
RUN pnpm install --frozen-lockfile
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
COPY apps/web apps/web
# The api's build builds packages/shared first and copies the SQL migrations into dist.
RUN pnpm --filter @jobfily/api build

# The web app, with the deploy facts its pages show (apps/web/src/site.ts). Each is a build argument;
# unset or empty, the page says so. Only these are declared, so no other value a host passes as a
# build argument (Render passes every environment variable) reaches the build.
FROM build AS web-build
ARG VITE_HOSTING
ARG VITE_MAIL_PROVIDER
ARG VITE_PRIVACY_CONTACT
ARG VITE_SOURCE_CODE_URL
# The extension in the Chrome Web Store: its item id (tried before the id of a copy built from source)
# and its page (the install dialog's "Add to Chrome" button). Unset until it is published there.
ARG VITE_EXTENSION_STORE_ID
ARG VITE_EXTENSION_STORE_URL
RUN pnpm --filter @jobfily/web build

# Production dependencies only, from the store the install above filled: nothing new is downloaded.
FROM build AS prod-deps
RUN rm -rf node_modules apps/*/node_modules packages/*/node_modules e2e/node_modules \
  && pnpm install --frozen-lockfile --prod --offline --filter "@jobfily/api..."

FROM ${CADDY_IMAGE} AS web
COPY deploy/Caddyfile deploy/jobfily.caddy /etc/caddy/
COPY --from=web-build /repo/apps/web/dist /srv

# The Caddy binary on its own for the render image. A plain copy leaves out the file capability the
# official image gives it (binding ports under 1024), which Render's port does not need.
FROM ${CADDY_IMAGE} AS caddy-binary
RUN cp /usr/bin/caddy /caddy

FROM ${NODE_IMAGE} AS app
ENV NODE_ENV=production
WORKDIR /app
# Owned by root and only readable by the user the app runs as, so the app cannot change its own code.
COPY --from=prod-deps /repo/node_modules node_modules
COPY --from=prod-deps /repo/packages/shared/package.json packages/shared/
COPY --from=prod-deps /repo/packages/shared/node_modules packages/shared/node_modules
COPY --from=build /repo/packages/shared/dist packages/shared/dist
COPY --from=prod-deps /repo/apps/api/package.json apps/api/
COPY --from=prod-deps /repo/apps/api/node_modules apps/api/node_modules
COPY --from=build /repo/apps/api/dist apps/api/dist
COPY deploy/entrypoint.sh /usr/local/bin/jobfily
# Fail the build if the runtime would miss what it needs: the shared package's build, the SQL files,
# the city file (GeoNames data) the city search reads, and the program that reads a CV's text.
RUN test -f packages/shared/dist/index.js \
  && ls apps/api/dist/database/migrations/*.up.sql > /dev/null \
  && test -f apps/api/dist/modules/places/infrastructure/cities.tsv.gz \
  && test -f apps/api/dist/modules/profile/infrastructure/pdf-text.child.js \
  && chmod 0755 /usr/local/bin/jobfily
USER node
WORKDIR /app/apps/api
ENTRYPOINT ["jobfily"]
CMD ["api"]

# Render (ADR 017): the app image plus Caddy and the built web app. No ENTRYPOINT, so a command Render
# runs (the worker's `jobfily worker`, the pre-deploy `jobfily migrate up`) means the same whether
# Render replaces the entrypoint or only the command.
FROM app AS render
# Caddy keeps nothing on disk (admin off, persist_config off), but has a writable home for its files.
ENV XDG_CONFIG_HOME=/tmp/caddy/config \
  XDG_DATA_HOME=/tmp/caddy/data \
  API_UPSTREAM=127.0.0.1:3000
USER root
COPY --from=caddy-binary /caddy /usr/local/bin/caddy
COPY deploy/Caddyfile.render deploy/jobfily.caddy /etc/caddy/
COPY --from=web-build /repo/apps/web/dist /srv
COPY deploy/render-start.sh /usr/local/bin/jobfily-render-web
# Render's SSH and dashboard shell, for a Docker image, need the user the app runs as to have a
# ~/.ssh folder (0700) and an account that is not locked: '*' allows no password, as for root.
# Then the build fails if the web app is missing or the Caddyfile does not load.
RUN install -d -m 0700 -o node -g node /home/node/.ssh \
  && usermod -p '*' node \
  && chmod 0755 /usr/local/bin/jobfily-render-web \
  && test -f /srv/index.html \
  && PORT=10000 caddy validate --config /etc/caddy/Caddyfile.render --adapter caddyfile > /dev/null 2>&1 \
  && rm -rf /tmp/caddy
USER node
ENTRYPOINT []
CMD ["jobfily-render-web"]
