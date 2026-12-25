#!/bin/bash
# Joblify's Render web service (ADR 017): Caddy and the api in one container.
#   Caddy  listens on Render's PORT (plain http; Render terminates HTTPS) with deploy/Caddyfile.render.
#   api    listens on 127.0.0.1:3000 only, so nothing reaches it except through Caddy.
# Render runs no init, so this script is the container's first process. If either process ends, the
# other is stopped and the container exits, so Render restarts it. A SIGTERM (or SIGINT) from Render
# reaches both: the api finishes its requests and closes its database pool, Caddy drains.
set -u

# The api reads PORT too: it gets 3000 here, and Render's PORT stays Caddy's.
: "${PORT:=10000}"

PORT=3000 LISTEN_HOST=127.0.0.1 jobfily api &
api=$!
caddy run --config /etc/caddy/Caddyfile.render --adapter caddyfile &
caddy=$!

stopping=0
stop() {
  if [ "$stopping" = 0 ]; then
    stopping=1
    kill -TERM "$api" "$caddy" 2> /dev/null || true
  fi
}
trap 'echo "jobfily-render-web: stop signal, stopping caddy and the api"; stop' TERM INT

# Returns when the first of the two ends, or when a trapped signal arrives.
wait -n "$api" "$caddy"
first=$?
if [ "$stopping" = 0 ]; then
  if kill -0 "$api" 2> /dev/null; then ended=caddy; else ended=api; fi
  echo "jobfily-render-web: $ended exited with status $first; stopping the other" >&2
fi
stop
wait "$api"
api_status=$?
wait "$caddy"

# A signal asked for the stop: the api's own status says whether it shut down cleanly. Otherwise a
# process ended by itself, which is never a success.
if [ "$first" -gt 128 ] && [ "$stopping" = 1 ] && [ -z "${ended:-}" ]; then
  exit "$api_status"
fi
[ "$first" = 0 ] && exit 1
exit "$first"
