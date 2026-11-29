PYTHON := $(CURDIR)/.venv/bin/python
SERVICE := backend/services/facilityos_service
WEB := frontend/facilityos_web
CORE := backend/services/facilityos_core
CARGO ?= cargo
COMPOSE := docker compose --project-name facilityos --env-file .env -f infra/docker/compose.yml

.PHONY: install install-backend install-frontend check test test-backend test-runtime test-frontend build contracts contracts-check infra-up migrate-control app-up check-core test-core build-core app-up-rust demo-up demo-down demo-reset demo-status test-demo

install: install-backend install-frontend

install-backend:
	UV_PROJECT_ENVIRONMENT=$(CURDIR)/.venv uv sync --project $(SERVICE) --extra test --group dev --locked

install-frontend:
	npm --prefix packages/portal-server ci --no-audit --no-fund
	npm --prefix packages/clients/typescript ci --no-audit --no-fund
	npm --prefix $(WEB) ci --no-audit --no-fund

check:
	$(PYTHON) scripts/verify_independence.py --runtime
	$(PYTHON) -m ruff check backend scripts
	npm --prefix packages/portal-server run typecheck
	npm --prefix $(WEB) run typecheck
	npm --prefix $(WEB) run lint
	npm --prefix packages/clients/typescript run typecheck

test: test-runtime test-backend test-frontend

test-runtime:
	cd backend/shared && ENV=test $(PYTHON) -m pytest -q

test-backend:
	cd $(SERVICE) && ENV=test $(PYTHON) -m pytest -q

test-frontend:
	npm --prefix packages/portal-server test
	npm --prefix $(WEB) test

build:
	npm --prefix packages/portal-server run build
	npm --prefix $(WEB) run build

contracts:
	$(PYTHON) scripts/export_openapi.py
	$(PYTHON) scripts/generate_types.py

contracts-check:
	$(PYTHON) scripts/export_openapi.py --check
	$(PYTHON) scripts/generate_types.py --check

infra-up:
	$(COMPOSE) up -d postgres redis rabbitmq

migrate-control:
	$(COMPOSE) run --rm api python -m alembic -x store=control upgrade control@head

app-up:
	$(COMPOSE) up -d api worker web

# Rust clinical core (backend/services/facilityos_core). Integration tests need
# FACILITYOS_TEST_DATABASE_URL: a disposable PostgreSQL server with a CREATEDB role.
check-core:
	cd $(CORE) && $(CARGO) fmt --check && $(CARGO) clippy --all-targets --locked -- -D warnings

test-core:
	cd $(CORE) && $(CARGO) test --locked

build-core:
	cd $(CORE) && $(CARGO) build --release --locked --bins

app-up-rust:
	$(COMPOSE) -f infra/docker/compose.rust.yml up -d api worker web

# Isolated, synthetic-only Rust demo; settings/keys stay in ignored .demo/.
demo-up demo-down demo-reset demo-status:
	./scripts/demo/demo.sh $(patsubst demo-%,%,$@)

test-demo:
	$(PYTHON) -m unittest discover -s scripts/demo -p 'test_*.py' -v
