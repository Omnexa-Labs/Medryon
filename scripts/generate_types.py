"""Generate only FacilityOS's TypeScript contract, with the locked local tool."""

import argparse
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ROOT / "packages/clients/typescript"
OUTPUT = PACKAGE / "src/facilityos_service.ts"


def generate(check=False):
    binary = PACKAGE / "node_modules/.bin/openapi-typescript"
    if not binary.exists():
        raise SystemExit(
            "Install this project's frontend dependencies first: make install-frontend"
        )
    with tempfile.TemporaryDirectory(prefix="facilityos-contract-") as temporary:
        result = Path(temporary) / "facilityos_service.ts"
        subprocess.run(
            [
                str(binary),
                str(ROOT / "packages/openapi/facilityos_service.json"),
                "-o",
                str(result),
                "--export-type",
                "--alphabetize",
            ],
            cwd=ROOT,
            check=True,
        )
        content = result.read_text()
        if check:
            if not OUTPUT.exists() or OUTPUT.read_text() != content:
                raise SystemExit("FacilityOS TypeScript types differ; run make contracts")
            print("FacilityOS TypeScript types are current.")
        else:
            OUTPUT.parent.mkdir(parents=True, exist_ok=True)
            OUTPUT.write_text(content)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    generate(parser.parse_args().check)
