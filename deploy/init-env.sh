#!/usr/bin/env bash
# Create the server's .env from .env.example with production values and fresh secrets.
# Usage on the server: deploy/init-env.sh <app domain> <media domain>
#   e.g. deploy/init-env.sh aiconnect.duckdns.org media.aiconnect.duckdns.org
# Refuses to overwrite an existing .env: the secrets in it protect the data already stored.
# The generated passwords are not printed; read them from .env on the server when needed.
set -euo pipefail

cd "$(dirname "$0")/.."

app_domain="${1:?usage: deploy/init-env.sh <app domain> <media domain>}"
media_domain="${2:?usage: deploy/init-env.sh <app domain> <media domain>}"

if [ -e .env ]; then
	echo "init-env: .env already exists; edit it instead" >&2
	exit 1
fi

secret() { openssl rand -base64 48 | tr -d '\n/+=' | cut -c1-"$1"; }

# Set KEY=value, replacing the line from .env.example or appending it.
set_value() {
	local key="$1" value="$2"
	if grep -q "^${key}=" .env; then
		awk -v k="$key" -v v="$value" 'BEGIN { FS = OFS = "=" } $1 == k { print k, v; next } { print }' \
			.env >.env.tmp && mv .env.tmp .env
	else
		printf '%s=%s\n' "$key" "$value" >>.env
	fi
}

umask 077
cp .env.example .env

set_value ENVIRONMENT production
set_value LOG_LEVEL INFO
set_value APP_DOMAIN "$app_domain"
set_value MEDIA_DOMAIN "$media_domain"
set_value CORS_ORIGINS "https://${app_domain}"
set_value VITE_API_URL "https://${app_domain}"
set_value MINIO_PUBLIC_URL "https://${media_domain}"
set_value COMPOSE_PROJECT_NAME aiconnect

set_value POSTGRES_USER aiconnect_app
set_value POSTGRES_PASSWORD "$(secret 32)"
set_value MINIO_ROOT_USER aiconnect_media
set_value MINIO_ROOT_PASSWORD "$(secret 32)"
set_value JWT_SECRET_KEY "$(secret 64)"

# Sized for a 4 GiB server: the course dataset needs far less than the demo defaults.
set_value ELASTICSEARCH_HEAP 384m
set_value ELASTICSEARCH_MEMORY_LIMIT 768m
set_value KAFKA_HEAP 256m
set_value KAFKA_MEMORY_LIMIT 512m

set_value AI_PROVIDER mock
set_value SEED_ADMIN_USERNAME admin
set_value SEED_ADMIN_EMAIL "admin@${app_domain}"
set_value SEED_ADMIN_PASSWORD "$(secret 20)"
set_value DEMO_SEED_PASSWORD "$(secret 16)"

echo "init-env: wrote .env for https://${app_domain} (media: https://${media_domain})"
