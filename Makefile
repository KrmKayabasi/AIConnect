# AI Connect — Docker Compose Automation
# Run `make` or `make help` to display all available targets.

COMPOSE ?= docker compose

.DEFAULT_GOAL := help
.PHONY: help env up up-build down down-v stop restart build ps config \
        up-core up-backend up-frontend \
        logs logs-backend logs-frontend logs-db logs-redis logs-minio \
        shell-backend shell-frontend shell-db shell-redis \
        migrate migrate-status test test-backend lint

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

up: ## Start all services in background
	@test -f .env || (cp .env.example .env && echo "Created .env from .env.example")
	$(COMPOSE) up -d

up-build: ## Build images and start all services in background
	@test -f .env || (cp .env.example .env && echo "Created .env from .env.example")
	$(COMPOSE) up -d --build

down: ## Stop and remove all containers and networks
	$(COMPOSE) down

down-v: ## Stop containers and remove volumes (destroys database data)
	$(COMPOSE) down -v

stop: ## Stop all services without removing containers
	$(COMPOSE) stop

restart: ## Restart all running containers
	$(COMPOSE) restart

build: ## Build or rebuild service images
	$(COMPOSE) build

ps: ## List running containers and health status
	@test -f .env || (cp .env.example .env && echo "Created .env from .env.example")
	$(COMPOSE) ps

config: ## Validate and view Compose configuration
	@test -f .env || (cp .env.example .env && echo "Created .env from .env.example")
	$(COMPOSE) config

up-core: ## Start only infrastructure services (PostgreSQL, Redis, MinIO)
	@test -f .env || (cp .env.example .env && echo "Created .env from .env.example")
	$(COMPOSE) up -d postgres redis minio minio-init

up-backend: ## Start backend service and dependencies
	@test -f .env || (cp .env.example .env && echo "Created .env from .env.example")
	$(COMPOSE) up -d backend

up-frontend: ## Start frontend dev server container
	@test -f .env || (cp .env.example .env && echo "Created .env from .env.example")
	$(COMPOSE) up -d frontend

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

migrate: ## Run Alembic database migrations in the backend container
	$(COMPOSE) exec backend alembic upgrade head

migrate-status: ## Show current database migration revision
	$(COMPOSE) exec backend alembic current

test: test-backend ## Run backend automated test suite (pytest)

test-backend: ## Run backend pytest suite in the backend container
	$(COMPOSE) exec backend pytest

lint: ## Run backend linter (ruff check) inside container
	$(COMPOSE) exec backend ruff check .
