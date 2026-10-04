"""Dependency direction is an executable architectural invariant."""

import ast
from pathlib import Path


def test_domain_and_application_do_not_import_adapters():
    root = Path(__file__).parents[1] / "app"
    violations = []
    for layer in ("domain", "application"):
        for path in (root / layer).glob("*.py"):
            for node in ast.walk(ast.parse(path.read_text())):
                names = (
                    [node.module or ""]
                    if isinstance(node, ast.ImportFrom)
                    else [n.name for n in node.names]
                    if isinstance(node, ast.Import)
                    else []
                )
                for name in names:
                    if name.startswith(
                        (
                            "sqlalchemy",
                            "fastapi",
                            "app.infrastructure",
                            "app.api",
                            "app.composition",
                        )
                    ):
                        violations.append(f"{path.name}:{node.lineno}:{name}")
    assert violations == []


def test_transport_does_not_write_database_models():
    root = Path(__file__).parents[1] / "app" / "api"
    for path in root.glob("*.py"):
        assert "app.infrastructure.persistence" not in path.read_text()
