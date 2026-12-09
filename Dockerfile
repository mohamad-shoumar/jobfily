# Two images from one build (ADR 015):
#   app (the default, last stage)  the api, the worker and the migrations: one image, started with
#                                  `api`, `worker` or `migrate` (deploy/entrypoint.sh).
#   web (--target web)             Caddy with the built web app and deploy/Caddyfile.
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
RUN pnpm --filter @jobfily/api build && pnpm --filter @jobfily/web build

# Production dependencies only, from the store the install above filled: nothing new is downloaded.
FROM build AS prod-deps
RUN rm -rf node_modules apps/*/node_modules packages/*/node_modules e2e/node_modules \
  && pnpm install --frozen-lockfile --prod --offline --filter "@jobfily/api..."

FROM ${CADDY_IMAGE} AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv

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
# Fail the build if the runtime would miss what it needs: the shared package's build, the SQL files
# and the city file (GeoNames data) the city search reads.
RUN test -f packages/shared/dist/index.js \
  && ls apps/api/dist/database/migrations/*.up.sql > /dev/null \
  && test -f apps/api/dist/modules/places/infrastructure/cities.tsv.gz \
  && chmod 0755 /usr/local/bin/jobfily
USER node
WORKDIR /app/apps/api
ENTRYPOINT ["jobfily"]
CMD ["api"]
