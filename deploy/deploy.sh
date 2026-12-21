#!/usr/bin/env bash
# Build and start the production stack from the commit that is checked out (WBS-13.1b).
# Run on the server from the repository root, or by deploy/ci-entry.sh after it has checked
# out the commit to deploy. Migrations run on the way up: the backend waits for the migrator.
set -euo pipefail

cd "$(dirname "$0")/.."

COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.demo.yml -f docker-compose.prod.yml)

# One deploy at a time, also when someone runs this by hand while CI deploys.
exec 9>/tmp/aiconnect-deploy.lock
if ! flock -w 1800 9; then
	echo "deploy: another deploy is still running" >&2
	exit 1
fi

test -f .env || { echo "deploy: .env is missing; run deploy/init-env.sh first" >&2; exit 1; }
app_domain="$(sed -n 's/^APP_DOMAIN=//p' .env | tail -n 1)"

echo "deploy: commit $(git rev-parse --short HEAD) ($(git log -1 --format=%s))"
"${COMPOSE[@]}" build --pull
"${COMPOSE[@]}" up -d --wait --wait-timeout 600 --remove-orphans

# The site answers through Caddy, i.e. the certificate and the proxy work too.
for attempt in $(seq 1 20); do
	if curl -fsS --max-time 5 "https://${app_domain}/health" >/dev/null; then
		echo "deploy: https://${app_domain} is healthy"
		break
	fi
	if [ "$attempt" -eq 20 ]; then
		echo "deploy: https://${app_domain}/health did not answer" >&2
		"${COMPOSE[@]}" ps
		exit 1
	fi
	sleep 6
done

docker image prune -f >/dev/null
docker builder prune -f --filter "until=168h" >/dev/null
echo "deploy: done"
