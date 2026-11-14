"""Check local application dependency boundaries; no clinical/runtime certification."""

import argparse
import importlib
import json
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def inside(path):
    resolved = path.resolve()
    if not resolved.is_relative_to(ROOT):
        raise ValueError(f"Application dependency escapes this checkout: {path}")
    if not resolved.exists():
        raise ValueError(f"Missing local application dependency: {path}")
    return resolved


def verify(runtime=False):
    for relative in (
        "packages/portal-server",
        "frontend/facilityos_web",
        "packages/clients/typescript",
    ):
        package = ROOT / relative
        data = json.loads((package / "package.json").read_text())
        for group in ("dependencies", "devDependencies", "optionalDependencies"):
            for name, version in data.get(group, {}).items():
                if version.startswith("file:"):
                    dependency = inside(package / version[5:])
                    actual = json.loads((dependency / "package.json").read_text())["name"]
                    if actual != name:
                        raise ValueError(f"Local package identity differs: {name} != {actual}")
        linked = package / "node_modules/@facilityos/portal-server"
        if linked.exists():
            inside(linked)
    for relative in ("backend/shared", "backend/services/facilityos_service"):
        package = ROOT / relative
        data = tomllib.loads((package / "pyproject.toml").read_text())
        for source in data.get("tool", {}).get("uv", {}).get("sources", {}).values():
            if isinstance(source, dict) and source.get("path"):
                inside(package / source["path"])
    tsconfig = json.loads((ROOT / "frontend/facilityos_web/tsconfig.json").read_text())
    for targets in tsconfig["compilerOptions"].get("paths", {}).values():
        for target in targets:
            inside(ROOT / "frontend/facilityos_web" / target.split("*")[0])
    if runtime:
        for name in (
            "shared",
            "shared.auth",
            "shared.events",
            "shared.erasure",
            "shared.observability",
        ):
            module = importlib.import_module(name)
            inside(Path(module.__file__))
    print("Local package paths and application runtime resolve inside FacilityOS.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runtime", action="store_true")
    verify(parser.parse_args().runtime)
