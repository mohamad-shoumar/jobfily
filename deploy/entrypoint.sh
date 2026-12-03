#!/bin/sh
# One image, several commands (ADR 001, ADR 015). Each `exec`s node, so node gets the stop signal
# and the api and worker shut down cleanly.
set -eu
cd /app/apps/api

case "${1:-}" in
  api) exec node dist/main.api.js ;;
  worker) exec node dist/main.worker.js ;;
  # Applies the SQL migrations shipped in dist/database/migrations, then exits.
  migrate) exec node dist/database/migrate.cli.js "${2:-up}" ;;
  # Health checks, run inside the running container (deploy/compose.yml).
  api-health)
    exec node -e '
      fetch(`http://127.0.0.1:${process.env.PORT ?? 3000}/health`, { signal: AbortSignal.timeout(5000) })
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`status ${res.status}`))))
        .then((body) => {
          console.log(`api up, database ${body.database}`);
          process.exit(body.database === "up" ? 0 : 1);
        })
        .catch((error) => {
          console.log(`api not answering: ${error.message}`);
          process.exit(1);
        });
    '
    ;;
  worker-health) exec node dist/modules/platform/interface/worker-health.cli.js ;;
  *)
    echo "usage: api | worker | migrate [up|down] | api-health | worker-health" >&2
    exit 64
    ;;
esac
