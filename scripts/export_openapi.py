"""Offline export of the single FacilityOS-owned API contract."""

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "packages/openapi/facilityos_service.json"


def export(check=False):
    environment = {
        **os.environ,
        "ENV": "test",
        "FACILITYOS_JWT_SECRET": "openapi-only-synthetic-not-for-runtime-0123456789",
        "FACILITYOS_DATABASE_URL": "sqlite+aiosqlite:///:memory:",
        "FACILITYOS_TENANT_DATABASES": "{}",
        "PYTHONHASHSEED": "0",
        "PYTHONPATH": str(ROOT / "backend/shared"),
    }
    result = subprocess.run(
        [
            sys.executable,
            "-c",
            "import json; from app.main import app; print(json.dumps(app.openapi(), sort_keys=True))",
        ],
        cwd=ROOT / "backend/services/facilityos_service",
        env=environment,
        text=True,
        capture_output=True,
        check=True,
    )
    content = json.dumps(json.loads(result.stdout), indent=2, sort_keys=True) + "\n"
    if check:
        if not OUTPUT.exists() or OUTPUT.read_text() != content:
            raise SystemExit("FacilityOS OpenAPI differs; run make contracts")
        print("FacilityOS OpenAPI is current.")
    else:
        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT.write_text(content)
        print("Wrote FacilityOS OpenAPI.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    export(parser.parse_args().check)
