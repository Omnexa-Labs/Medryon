PYTHON := $(CURDIR)/.venv/bin/python
REFERENCE := backend/services/facilityos_service
WEB := frontend/facilityos_web
CORE := backend/services/facilityos_core
PROTOTYPE := docs/design/prototype/2026-12-06
CARGO ?= cargo
# Keep the existing project/volume namespace so a rename cannot create a second store.
COMPOSE := docker compose --project-name facilityos --env-file .env -f infra/docker/compose.yml

.PHONY: install install-backend install-frontend install-reference check check-frontend check-reference test test-backend test-runtime test-reference test-frontend build build-frontend contracts contracts-check infra-up migrate-control migrate-tenant app-up check-core test-core build-core app-up-rust migrate-control-rust demo-up demo-down demo-reset demo-status test-demo prototype-build prototype-serve test-prototype

install: install-backend install-frontend

install-backend:
	cd $(CORE) && $(CARGO) fetch --locked

install-frontend:
	npm --prefix packages/portal-server ci --no-audit --no-fund
	npm --prefix packages/clients/typescript ci --no-audit --no-fund
	npm --prefix $(WEB) ci --no-audit --no-fund

check: check-core check-frontend contracts-check

check-frontend:
	npm --prefix packages/portal-server run typecheck
	npm --prefix $(WEB) run typecheck
	npm --prefix $(WEB) run lint
	npm --prefix packages/clients/typescript run typecheck

# Rust integration tests require a disposable PostgreSQL server and CREATEDB role.
test: test-core test-frontend test-prototype test-demo

test-backend: test-core

test-frontend:
	npm --prefix packages/portal-server test
	npm --prefix $(WEB) test

build: build-core build-frontend

build-frontend:
	npm --prefix packages/portal-server run build
	npm --prefix $(WEB) run build

# Rust verifies the route inventory and invokes the locked TypeScript generator.
contracts:
	cd $(CORE) && $(CARGO) run --locked --quiet --bin facilityos-contract -- --root $(CURDIR)

contracts-check:
	cd $(CORE) && $(CARGO) run --locked --quiet --bin facilityos-contract -- --root $(CURDIR) --check

infra-up:
	$(COMPOSE) up -d postgres redis rabbitmq

migrate-control:
	$(COMPOSE) run --rm api facilityos-migrate --store control

migrate-tenant:
	@test -n "$(AUTHORITY)" || (echo 'Set AUTHORITY to the configured tenant authority.' >&2; exit 1)
	$(COMPOSE) run --rm api facilityos-migrate --store tenant --authority "$(AUTHORITY)"

app-up:
	$(COMPOSE) up -d api worker web

check-core:
	cd $(CORE) && $(CARGO) fmt --check && $(CARGO) clippy --all-targets --locked -- -D warnings

test-core:
	cd $(CORE) && $(CARGO) test --locked

build-core:
	cd $(CORE) && $(CARGO) build --release --locked --bins

# Compatibility aliases: the default runtime is now Rust.
app-up-rust: app-up
migrate-control-rust: migrate-control

# Optional historical reference checks, not a Medryon operational path.
install-reference:
	UV_PROJECT_ENVIRONMENT=$(CURDIR)/.venv uv sync --project $(REFERENCE) --extra test --group dev --locked

check-reference:
	$(PYTHON) scripts/verify_independence.py --runtime
	$(PYTHON) -m ruff check backend scripts

test-reference: test-runtime
	cd $(REFERENCE) && ENV=test $(PYTHON) -m pytest -q

test-runtime:
	cd backend/shared && ENV=test $(PYTHON) -m pytest -q

# Isolated synthetic Rust demo; settings/keys stay in ignored .demo/.
demo-up demo-down demo-reset demo-status:
	./scripts/demo/demo.sh $(patsubst demo-%,%,$@)

test-demo:
	bash scripts/demo/test_demo.sh

prototype-build:
	node --max-old-space-size=512 $(PROTOTYPE)/build.mjs

prototype-serve:
	node --max-old-space-size=96 $(PROTOTYPE)/serve.mjs

test-prototype:
	node --test $(PROTOTYPE)/src/*.test.mjs
