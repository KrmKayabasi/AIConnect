# AI Connect — Docker Compose Automation
# Run `make` or `make help` to display all available targets.

COMPOSE ?= docker compose
# Backend checks run inside the backend container (the whole ./backend folder is mounted).
# Frontend checks run on the host, because the frontend container only mounts src/, public/
# and index.html and would check stale copies of package.json and the config files.
BACKEND_EXEC = $(COMPOSE) exec backend
NPM = npm --prefix frontend

# Disposable test credentials for the E2E demo stack (override to taste). They are
# only ever used against the throwaway `make e2e` database, never production data.
E2E_ADMIN_PASSWORD ?= e2e-admin-pass
E2E_DEMO_PASSWORD ?= e2e-demo-pass
E2E_BROWSERS ?= chromium
E2E_COMMA := ,
E2E_PLAYWRIGHT_BROWSERS := $(if $(filter all,$(E2E_BROWSERS)),chromium firefox webkit,$(subst $(E2E_COMMA), ,$(E2E_BROWSERS)))
# Passed to the migrator so scripts/seed.py and scripts/seed_demo.py accept non-placeholder values.
E2E_SEED_ENV = SEED_ADMIN_USERNAME=e2e_admin SEED_ADMIN_EMAIL=e2e_admin@example.com \
               SEED_ADMIN_PASSWORD=$(E2E_ADMIN_PASSWORD) DEMO_SEED_PASSWORD=$(E2E_DEMO_PASSWORD)

.DEFAULT_GOAL := help
.PHONY: help env up up-app up-full up-all down down-v stop restart build ps config \
        logs logs-backend logs-frontend logs-db logs-redis logs-minio \
        shell-backend shell-frontend shell-db shell-redis \
        config-check migrate migrate-status search-reindex ai-usage test test-backend test-backend-cov test-frontend \
        lint format format-check typecheck build-frontend audit security-scan ci \
        e2e e2e-install

help: ## Show this help message
	@echo "AI Connect — Docker Compose Automation"
	@echo ""
	@echo "Usage: make [target]"
	@echo ""
	@echo "Targets:"
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-18s %s\n", $$1, $$2}'

env: ## Copy .env.example to .env if .env does not exist
	@if [ ! -f .env ]; then \
		cp .env.example .env && echo "Created .env from .env.example"; \
	else \
		echo ".env already exists"; \
	fi

up: ## Start core infrastructure only (PostgreSQL, Redis, MinIO)
	@test -f .env || (cp .env.example .env && echo "Created .env from .env.example")
	$(COMPOSE) up -d

up-app: env ## Build and start core + backend and frontend
	$(COMPOSE) --profile app up -d --build

up-full: env ## Build and start core + Elasticsearch, Kafka and their workers
	$(COMPOSE) --profile full up -d --build

up-all: env ## Build and start every service (core + app + full)
	$(COMPOSE) --profile app --profile full up -d --build

down: ## Stop and remove all containers and networks
	$(COMPOSE) --profile "*" down

down-v: ## Stop containers and remove volumes (destroys database data)
	$(COMPOSE) --profile "*" down -v

stop: ## Stop all services without removing containers
	$(COMPOSE) --profile "*" stop

restart: ## Restart all running containers
	$(COMPOSE) --profile "*" restart

build: ## Build or rebuild service images
	$(COMPOSE) --profile app build

ps: ## List running containers and health status
	@test -f .env || (cp .env.example .env && echo "Created .env from .env.example")
	$(COMPOSE) ps

config: ## Validate and view Compose configuration
	@test -f .env || (cp .env.example .env && echo "Created .env from .env.example")
	$(COMPOSE) config

logs: ## Follow logs of all running services
	$(COMPOSE) logs -f

logs-backend: ## Follow backend service logs
	$(COMPOSE) logs -f backend

logs-frontend: ## Follow frontend service logs
	$(COMPOSE) logs -f frontend

logs-db: ## Follow PostgreSQL database logs
	$(COMPOSE) logs -f postgres

logs-redis: ## Follow Redis cache logs
	$(COMPOSE) logs -f redis

logs-minio: ## Follow MinIO object storage logs
	$(COMPOSE) logs -f minio

shell-backend: ## Open an interactive shell inside the backend container
	$(COMPOSE) exec backend /bin/sh

shell-frontend: ## Open an interactive shell inside the frontend container
	$(COMPOSE) exec frontend /bin/sh

shell-db: ## Open interactive psql shell connected to PostgreSQL database
	$(COMPOSE) exec postgres sh -c 'exec psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'

shell-redis: ## Open interactive redis-cli shell
	$(COMPOSE) exec redis redis-cli

migrate: ## Run Alembic database migrations (one-shot migrator; no running backend needed)
	$(COMPOSE) run --rm migrator

seed: ## Seed required data (administrator, topics, tags); run after migrations
	$(COMPOSE) run --rm migrator python scripts/seed.py

.PHONY: seed-demo
seed-demo: migrate ## Populate the demo dataset and rebuild the search indices
	$(COMPOSE) --profile full up -d --wait redis minio elasticsearch
	$(COMPOSE) run --rm minio-init
	$(COMPOSE) run --rm migrator python scripts/seed_demo.py

search-reindex: ## Rebuild the Elasticsearch indices from the database (full profile; after seeding)
	$(COMPOSE) --profile full run --rm search-indexer python -m app.modules.search.reindex

migrate-status: ## Show current database migration revision
	$(COMPOSE) run --rm migrator alembic current

ai-usage: ## Print AI calls, failures, tokens and cost per day and provider (last 7 days)
	$(BACKEND_EXEC) python scripts/ai_usage_report.py

test: test-backend test-frontend ## Run backend and frontend test suites

test-backend: ## Run backend pytest suite in the backend container
	$(BACKEND_EXEC) pytest

test-backend-cov: ## Run backend tests with the CI coverage gate (70%)
	$(BACKEND_EXEC) pytest --cov=app --cov-report=term-missing --cov-report=xml --cov-fail-under=70

test-frontend: ## Run frontend unit tests (Vitest) on the host
	$(NPM) test

lint: ## Run backend (ruff check) and frontend (eslint) linters
	$(BACKEND_EXEC) ruff check .
	$(NPM) run lint

format: ## Format backend (ruff format) and frontend (prettier) files in place
	$(BACKEND_EXEC) ruff format .
	$(NPM) run format

format-check: ## Check formatting without changing files, as CI does
	$(BACKEND_EXEC) ruff format --check .
	$(NPM) run format:check

typecheck: ## Run the frontend TypeScript check
	$(NPM) run typecheck

build-frontend: ## Build the frontend production bundle on the host
	$(NPM) run build

audit: ## Audit backend (pip-audit) and frontend (npm audit) dependencies
	$(BACKEND_EXEC) pip-audit -r requirements.txt -r requirements-dev.txt
	$(NPM) audit --audit-level=high

security-scan: env ## Run OWASP ZAP baseline scan against frontend and /api/v1 of the full stack
	$(COMPOSE) --profile full --profile app up -d --build
	$(COMPOSE) --profile full --profile app up -d --no-recreate --wait --wait-timeout 180 postgres redis minio elasticsearch kafka backend frontend ai-worker event-relay
	@mkdir -p tests/security/reports && chmod a+rwx tests/security/reports
	@NET="$$(docker inspect --format '{{range $$k, $$v := .NetworkSettings.Networks}}{{$$k}}{{end}}' "$$($(COMPOSE) ps -q backend)")"; \
	status=0; \
	docker run --rm --network "$$NET" -v "$$(pwd)/tests/security:/zap/wrk:rw" ghcr.io/zaproxy/zaproxy:stable \
		zap-baseline.py -t http://frontend:3000 -j -m 1 -c zap-baseline.conf -r reports/zap-frontend-report.html -I || status=$$?; \
	docker run --rm --network "$$NET" -v "$$(pwd)/tests/security:/zap/wrk:rw" ghcr.io/zaproxy/zaproxy:stable \
		zap-baseline.py -t http://backend:8000/api/v1 -z "-openapiurl http://backend:8000/openapi.json -openapitargeturl http://backend:8000" -c zap-baseline.conf -r reports/zap-api-report.html -I || status=$$?; \
	exit $$status

ci: config-check lint format-check typecheck migrate test-backend-cov test-frontend build-frontend audit build ## Run the same checks as the CI pipeline
	@echo "All CI checks passed."

config-check:
	@test -f .env || (cp .env.example .env && echo "Created .env from .env.example")
	$(COMPOSE) config --quiet

e2e-install: ## Install the E2E dependencies and the selected Playwright browsers (WBS-12.2b / WBS-12.2c)
	cd tests/e2e && npm install && npx playwright install $(E2E_PLAYWRIGHT_BROWSERS)

e2e: $(if $(E2E_SKIP_INSTALL),,e2e-install) ## Run the Playwright E2E suite against a full demo stack with the mock AI provider (WBS-12.2b / WBS-12.2c)
	@test -f .env || (cp .env.example .env && echo "Created .env from .env.example")
	# Mock AI provider, and a very high sign-in rate limit so the suite's repeated
	# registrations and logins from one host IP are never throttled (NFR-07 default is 5/15min).
	AI_PROVIDER=mock LOGIN_RATE_LIMIT_ATTEMPTS=100000 $(COMPOSE) --profile app --profile full up -d --build --wait
	$(COMPOSE) run --rm migrator
	$(E2E_SEED_ENV) $(COMPOSE) run --rm migrator python scripts/seed.py
	$(E2E_SEED_ENV) ELASTICSEARCH_TIMEOUT_SECONDS=60 $(COMPOSE) run --rm migrator python scripts/seed_demo.py
	ELASTICSEARCH_TIMEOUT_SECONDS=60 $(COMPOSE) --profile full run --rm search-indexer python -m app.modules.search.reindex
	cd tests/e2e && E2E_DEMO_PASSWORD=$(E2E_DEMO_PASSWORD) E2E_BROWSERS=$(E2E_BROWSERS) npm test
