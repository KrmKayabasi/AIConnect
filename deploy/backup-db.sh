#!/usr/bin/env bash
# Dump the production database to ~/backups and keep the newest 7 dumps (WBS-13.1b).
# Installed as a nightly cron job by deploy/setup-server.sh; also safe to run by hand.
# Restore: gunzip -c <file> | docker compose ... exec -T postgres psql -U "$POSTGRES_USER" "$POSTGRES_DB"
set -euo pipefail

cd "$(dirname "$0")/.."

COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.demo.yml -f docker-compose.prod.yml)
backup_dir="${BACKUP_DIR:-$HOME/backups}"
keep="${BACKUP_KEEP:-7}"

mkdir -p "$backup_dir"
file="${backup_dir}/aiconnect-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"

# pg_dump runs inside the container with the container's own credentials.
"${COMPOSE[@]}" exec -T postgres sh -c 'pg_dump --no-owner -U "$POSTGRES_USER" "$POSTGRES_DB"' \
	| gzip >"${file}.partial"
mv "${file}.partial" "$file"
echo "backup-db: wrote ${file} ($(du -h "$file" | cut -f1))"

ls -1t "$backup_dir"/aiconnect-*.sql.gz | tail -n "+$((keep + 1))" | xargs -r rm --
