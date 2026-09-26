"""Test bootstrap for `backend/shared`.

Same pattern as every service conftest: put the source tree on `sys.path`
ahead of any installed copy so `import shared` resolves to the checkout
under test, not the snapshot `uv` installed into the venv.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest
import structlog

SHARED_ROOT = Path(__file__).resolve().parents[1]
if str(SHARED_ROOT) not in sys.path:
    sys.path.insert(0, str(SHARED_ROOT))

TEST_SECRET = "shared-test-only-secret-not-for-production-0123456789"


@pytest.fixture
def secret() -> str:
    return TEST_SECRET


@pytest.fixture(autouse=True)
def _clear_structlog_context():
    structlog.contextvars.clear_contextvars()
    yield
    structlog.contextvars.clear_contextvars()
