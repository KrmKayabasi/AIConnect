# AI Connect — Docker Compose Automation
# Run `make` or `make help` to display all available targets.

COMPOSE ?= docker compose
DEMO_COMPOSE = $(COMPOSE) -f docker-compose.yml -f docker-compose.demo.yml
# Backend checks run inside the backend container (the whole ./backend folder is mounted).
# Frontend checks run on the host, because the frontend container only mounts src/, public/
# and index.html and would check stale copies of package.json and the config files.
BACKEND_EXEC = $(COMPOSE) exec backend
NPM = npm --prefix frontend

# Disposable test credentials for the E2E and clean-clone demo stacks (override to taste).
# Never used in production; `make demo` honors non-placeholder passwords already in .env.
E2E_ADMIN_USERNAME ?= e2e_admin
E2E_ADMIN_PASSWORD ?= e2e-admin-pass
E2E_DEMO_PASSWORD ?= e2e-demo-pass
E2E_BROWSERS ?= chromium
E2E_COMMA := ,
E2E_PLAYWRIGHT_BROWSERS := $(if $(filter all,$(E2E_BROWSERS)),chromium firefox webkit,$(subst $(E2E_COMMA), ,$(E2E_BROWSERS)))
DEMO_ADMIN_PASSWORD ?= demo-admin-pass
DEMO_MEMBER_PASSWORD ?= demo-member-pass
# Passed to the migrator so scripts/seed.py and scripts/seed_demo.py accept non-placeholder values.
E2E_SEED_ENV = SEED_ADMIN_USERNAME=$(E2E_ADMIN_USERNAME) SEED_ADMIN_EMAIL=$(E2E_ADMIN_USERNAME)@example.com \
               SEED_ADMIN_PASSWORD=$(E2E_ADMIN_PASSWORD) DEMO_SEED_PASSWORD=$(E2E_DEMO_PASSWORD)

.DEFAULT_GOAL := help
.PHONY: help env up up-app up-full up-all down down-v stop restart build ps config \
        demo demo-down demo-reset \
        logs logs-backend logs-frontend logs-db logs-redis logs-minio \
        shell-backend shell-frontend shell-db shell-redis \
        config-check migrate migrate-status convert-images search-reindex ai-usage test test-backend test-backend-cov test-frontend \
        lint format format-check typecheck build-frontend audit security-scan ci \
        e2e e2e-install fault-test \
        load-test perf-seed perf-upload perf-ai-timeout perf-ai-real perf-restore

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

.PHONY: reset-login-limit
reset-login-limit: ## Clear sign-in lockouts (Redis keeps them across down/up; they last 15 min)
	$(COMPOSE) exec redis sh -c "redis-cli --scan --pattern 'rate:login:*' | xargs -r redis-cli del"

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

convert-images: ## Convert images uploaded before WebP conversion (deletes the originals; run once after migrating)
	$(COMPOSE) run --rm migrator python scripts/convert_images.py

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
	$(BACKEND_EXEC) pip-audit -r requirements.txt -r requirements-dev.txt --ignore-vuln CVE-2026-137940 # see ci.yml
	$(NPM) audit --audit-level=high

security-scan: env ## Run OWASP ZAP baseline scan against frontend and /api/v1 of the full stack
	$(COMPOSE) --profile full --profile app up -d --build
	$(COMPOSE) --profile full --profile app up -d --no-recreate --wait --wait-timeout 180 postgres redis minio elasticsearch kafka backend frontend ai-worker event-relay
	@mkdir -p tests/security/reports && chmod a+rwx tests/security/reports
	@NET="$$(docker inspect --format '{{range $$k, $$v := .NetworkSettings.Networks}}{{$$k}}{{end}}' "$$($(COMPOSE) ps -q backend)")"; \
	status=0; \
	docker run --rm --network "$$NET" -v "$$(pwd)/tests/security:/zap/wrk:rw" ghcr.io/zaproxy/zaproxy:stable \
		zap-baseline.py -t http://frontend:3000 -j -m 1 -c zap-rules.tsv -r reports/zap-frontend-report.html -I || status=$$?; \
	docker run --rm --network "$$NET" -v "$$(pwd)/tests/security:/zap/wrk:rw" ghcr.io/zaproxy/zaproxy:stable \
		zap-baseline.py -t http://backend:8000/api/v1 -z "-openapiurl http://backend:8000/openapi.json -openapitargeturl http://backend:8000" -c zap-rules.tsv -r reports/zap-api-report.html -I || status=$$?; \
	exit $$status

ci: config-check lint format-check typecheck migrate test-backend-cov test-frontend build-frontend audit build ## Run the same checks as the CI pipeline
	@echo "All CI checks passed."

config-check:
	@test -f .env || (cp .env.example .env && echo "Created .env from .env.example")
	$(COMPOSE) config --quiet
	$(DEMO_COMPOSE) config --quiet

demo: env ## Build and start the full production-like demo stack with seeded data (NFR-30)
	$(DEMO_COMPOSE) build
	$(DEMO_COMPOSE) up -d --wait --wait-timeout 240
	$(DEMO_COMPOSE) run --rm migrator
	@set -e; \
	read_dotenv() { \
		awk -v key="$$1" ' \
			/^[[:space:]]*#/ || /^[[:space:]]*$$/ { next } \
			{ \
				line = $$0; sub(/\r$$/, "", line); \
				pos = index(line, "="); if (pos == 0) next; \
				k = substr(line, 1, pos - 1); gsub(/^[[:space:]]+|[[:space:]]+$$/, "", k); \
				if (k == key) { \
					v = substr(line, pos + 1); gsub(/^[[:space:]]+|[[:space:]]+$$/, "", v); val = v; \
				} \
			} \
			END { print val } \
		' .env; \
	}; \
	is_placeholder() { \
		lc="$$(printf '%s' "$$1" | tr '[:upper:]' '[:lower:]' | sed 's/^[[:space:]]*//;s/[[:space:]]*$$//')"; \
		case "$$lc" in \
			""|change-me|changeme|change_me|replace-me|your-password-here|your-password|placeholder) return 0 ;; \
			*) return 1 ;; \
		esac; \
	}; \
	admin_user="$${SEED_ADMIN_USERNAME:-$$(read_dotenv SEED_ADMIN_USERNAME)}"; \
	admin_email="$${SEED_ADMIN_EMAIL:-$$(read_dotenv SEED_ADMIN_EMAIL)}"; \
	admin_pass="$${SEED_ADMIN_PASSWORD:-$$(read_dotenv SEED_ADMIN_PASSWORD)}"; \
	demo_pass="$${DEMO_SEED_PASSWORD:-$$(read_dotenv DEMO_SEED_PASSWORD)}"; \
	ai_provider="$${AI_PROVIDER:-$$(read_dotenv AI_PROVIDER)}"; \
	frontend_port="$${FRONTEND_PORT:-$$(read_dotenv FRONTEND_PORT)}"; \
	minio_console_port="$${MINIO_CONSOLE_PORT:-$$(read_dotenv MINIO_CONSOLE_PORT)}"; \
	test -n "$$ai_provider" || ai_provider="mock"; \
	test -n "$$frontend_port" || frontend_port="3000"; \
	test -n "$$minio_console_port" || minio_console_port="9001"; \
	if is_placeholder "$$admin_user"; then admin_user="admin"; fi; \
	if is_placeholder "$$admin_email"; then admin_email="admin@example.com"; fi; \
	used_default_admin=0; used_default_demo=0; \
	if is_placeholder "$$admin_pass"; then admin_pass="$(DEMO_ADMIN_PASSWORD)"; used_default_admin=1; fi; \
	if is_placeholder "$$demo_pass"; then demo_pass="$(DEMO_MEMBER_PASSWORD)"; used_default_demo=1; fi; \
	SEED_ADMIN_USERNAME="$$admin_user" SEED_ADMIN_EMAIL="$$admin_email" \
	SEED_ADMIN_PASSWORD="$$admin_pass" DEMO_SEED_PASSWORD="$$demo_pass" \
		$(DEMO_COMPOSE) run --rm \
		-e SEED_ADMIN_USERNAME -e SEED_ADMIN_EMAIL -e SEED_ADMIN_PASSWORD \
		migrator python scripts/seed.py; \
	SEED_ADMIN_USERNAME="$$admin_user" SEED_ADMIN_EMAIL="$$admin_email" \
	SEED_ADMIN_PASSWORD="$$admin_pass" DEMO_SEED_PASSWORD="$$demo_pass" \
		$(DEMO_COMPOSE) run --rm \
		-e SEED_ADMIN_USERNAME -e SEED_ADMIN_EMAIL -e SEED_ADMIN_PASSWORD -e DEMO_SEED_PASSWORD \
		migrator python scripts/seed_demo.py; \
	$(DEMO_COMPOSE) run --rm search-indexer python -m app.modules.search.reindex; \
	echo ""; \
	echo "========================================================================"; \
	echo "AI Connect Demo Ready (AI_PROVIDER=$$ai_provider)"; \
	echo "========================================================================"; \
	echo "URLs:"; \
	echo "  Frontend : http://localhost:$$frontend_port"; \
	echo "  API Docs : http://localhost:8000/docs"; \
	echo "  Health   : http://localhost:8000/health"; \
	echo "  MinIO    : http://localhost:$$minio_console_port"; \
	echo ""; \
	echo "Credentials:"; \
	if [ "$$used_default_admin" -eq 1 ]; then \
		echo "  Admin        : $$admin_user (password: $$admin_pass [demo default])"; \
	else \
		echo "  Admin        : $$admin_user (password: configured in .env/environment)"; \
	fi; \
	if [ "$$used_default_demo" -eq 1 ]; then \
		echo "  Demo members : password '$$demo_pass' [demo default] (@example.com)"; \
	else \
		echo "  Demo members : password configured in .env/environment (@example.com)"; \
	fi; \
	echo ""; \
	echo "Walkthrough accounts:"; \
	echo "  demo_prism (interest tags), demo_orbit (follows), demo_drift (new member)"; \
	echo "All demo usernames:"; \
	echo "  demo_prism demo_orbit demo_drift demo_lichen demo_ember demo_comet demo_loam"; \
	echo "  demo_quartz demo_fern demo_lumen demo_dune demo_moss demo_cinder demo_glint"; \
	echo "  demo_tide demo_flint demo_reed demo_cirrus demo_shale demo_wisp"; \
	echo "========================================================================"

demo-down: ## Stop the demo stack and keep its database, media and search volumes
	$(DEMO_COMPOSE) down --remove-orphans

demo-reset: ## Destroy the demo containers and volumes after confirmation (deletes all data)
	@printf "Delete all demo containers and data volumes (postgres, redis, minio, elasticsearch, kafka)? [y/N] "; \
	read -r answer; \
	case "$$answer" in \
		y|Y|yes|YES) $(DEMO_COMPOSE) down -v --remove-orphans ;; \
		*) echo "Aborted; demo volumes kept."; exit 1 ;; \
	esac

fault-test: export E2E_ADMIN_USERNAME := $(E2E_ADMIN_USERNAME)
fault-test: export E2E_ADMIN_PASSWORD := $(E2E_ADMIN_PASSWORD)
fault-test: $(if $(E2E_SKIP_INSTALL),,e2e-install) ## Inject demo outages and check automatic restarts (WBS-12.2d)
	bash tests/e2e/fault/run_faults.sh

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
	cd tests/e2e && E2E_DEMO_PASSWORD=$(E2E_DEMO_PASSWORD) E2E_BROWSERS=$(E2E_BROWSERS) \
		E2E_ADMIN_USERNAME=$(E2E_ADMIN_USERNAME) E2E_ADMIN_PASSWORD=$(E2E_ADMIN_PASSWORD) npm test

# ---- Performance tests (WBS-12.3b, tests/performance/README.md) ----------------------------
# Locust and the timing scripts run in a container on the demo stack's network, so start the
# demo first (`make demo`). Every setting is the limits table's (Design Spec §3) except one:
# while a target runs, the backend gets a high sign-in limit, because 100 members sign in from
# the single load-generator address and NFR-07 allows 5 per 15 min. Sign-in is not measured.
# Each target puts the backend (and the AI worker) back on the .env values when it ends;
# `make perf-restore` does the same by hand if a target was interrupted.
LOCUST_IMAGE ?= locustio/locust:2.48.0
LOAD_TEST_USERS ?= 100
LOAD_TEST_SPAWN_RATE ?= 10
LOAD_TEST_RUN_TIME ?= 10m
# Disposable password of the perf_user_* members (scripts/seed_performance.py). It is set
# when the members are created, so change it together with `seed_performance.py --clean`.
PERF_USER_PASSWORD ?= Perf_test_password_123
PERF_LOGIN_ATTEMPTS ?= 100000
PERF_AI_TIMEOUT ?= 60
# Optional MP4 of at most AI_VIDEO_MAX_BYTES (10 MiB) for the video requests of perf-ai-real.
AI_TIMING_VIDEO ?=
PERF_DIR = tests/performance
PERF_REPORTS = $(PERF_DIR)/reports
PERF_RAISE_LOGIN = LOGIN_RATE_LIMIT_ATTEMPTS=$(PERF_LOGIN_ATTEMPTS)
# Runs a container on the demo network with tests/performance as its working folder.
PERF_DOCKER_RUN = NET="$$(docker inspect --format '{{range $$k, $$v := .NetworkSettings.Networks}}{{$$k}}{{end}}' "$$($(DEMO_COMPOSE) ps -q backend)")"; \
	docker run --rm --network "$$NET" -v "$$(pwd)/$(PERF_DIR):/mnt/perf" -w /mnt/perf \
	-e PYTHONDONTWRITEBYTECODE=1 -e PERF_USER_PASSWORD="$(PERF_USER_PASSWORD)" -e LOAD_TEST_OUTPUT_DIR=reports
PERF_TIMING = --entrypoint python $(LOCUST_IMAGE) timing.py --host http://backend:8000 --output reports

perf-seed: env ## Load the performance seed (200 members, 2,000 follows, 10,000 posts) into the demo stack
	$(DEMO_COMPOSE) run --rm -e PERF_USER_PASSWORD="$(PERF_USER_PASSWORD)" migrator python scripts/seed_performance.py
	@mkdir -p $(PERF_REPORTS) && chmod a+rwx $(PERF_REPORTS)

load-test: perf-seed ## TS-73/74: 100 Locust users with the Test Spec 4.2 mix on the demo stack (NFR-09, NFR-10)
	$(DEMO_COMPOSE) run --rm search-indexer python -m app.modules.search.reindex
	$(PERF_RAISE_LOGIN) $(DEMO_COMPOSE) up -d --no-deps --wait backend
	@sh $(PERF_DIR)/machine-info.sh "$(LOCUST_IMAGE)" | tee $(PERF_REPORTS)/machine.txt
	@status=0; $(PERF_DOCKER_RUN) $(LOCUST_IMAGE) -f locustfile.py --headless \
		--host http://backend:8000 -u $(LOAD_TEST_USERS) -r $(LOAD_TEST_SPAWN_RATE) -t $(LOAD_TEST_RUN_TIME) \
		--reset-stats --csv reports/load --html reports/load.html --only-summary || status=$$?; \
	$(DEMO_COMPOSE) up -d --no-deps --wait backend; \
	exit $$status

perf-upload: perf-seed ## TS-75: time 20 maximum-size image and video uploads each (NFR-11)
	$(PERF_RAISE_LOGIN) $(DEMO_COMPOSE) up -d --no-deps --wait backend
	@status=0; $(PERF_DOCKER_RUN) $(PERF_TIMING) upload || status=$$?; \
	$(DEMO_COMPOSE) up -d --no-deps --wait backend; \
	exit $$status

# The mock fails at once when its delay is longer than AI_TIMEOUT_SECONDS, so the delay is set
# equal to the timeout: the call then runs until the worker's own limit cuts it off.
perf-ai-timeout: perf-seed ## TS-77: a provider call with no answer is marked failed at 60 s (mock provider)
	AI_PROVIDER=mock AI_MOCK_MODE=slow AI_MOCK_DELAY_SECONDS=$(PERF_AI_TIMEOUT) AI_TIMEOUT_SECONDS=$(PERF_AI_TIMEOUT) \
		$(PERF_RAISE_LOGIN) $(DEMO_COMPOSE) up -d --no-deps --wait backend ai-worker
	@status=0; $(PERF_DOCKER_RUN) $(PERF_TIMING) ai-timeout --timeout $(PERF_AI_TIMEOUT) || status=$$?; \
	$(DEMO_COMPOSE) up -d --no-deps --wait backend ai-worker; \
	exit $$status

perf-ai-real: perf-seed ## TS-77: time 10 text, 5 image and 2 video AI requests with the provider in .env (NFR-13)
	$(PERF_RAISE_LOGIN) $(DEMO_COMPOSE) up -d --no-deps --wait backend
	@status=0; $(PERF_DOCKER_RUN) $(if $(AI_TIMING_VIDEO),-v "$(abspath $(AI_TIMING_VIDEO)):/mnt/video.mp4:ro") \
		$(PERF_TIMING) ai-real $(if $(AI_TIMING_VIDEO),--video /mnt/video.mp4) || status=$$?; \
	$(DEMO_COMPOSE) up -d --no-deps --wait backend; \
	exit $$status

perf-restore: ## Put the backend and AI worker back on the .env settings after an interrupted perf target
	$(DEMO_COMPOSE) up -d --no-deps --wait backend ai-worker
