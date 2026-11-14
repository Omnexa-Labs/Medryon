#!/usr/bin/env python3
"""Verify the FacilityOS design documents, never application or hosted behavior."""

import hashlib
import json
import re
from pathlib import Path

root = Path(__file__).resolve().parents[3]
folder = root / "docs/architecture/facilityos"
spec = folder / "01_RECONCILED_SPECIFICATION.md"
arch = folder / "02_SYSTEM_ARCHITECTURE.md"
text = spec.read_text()
ids = set(re.findall(r"^### (F\d{2}) ", text, re.M))
assert ids == {f"F{x:02d}" for x in range(1, 47)}
assert (
    hashlib.sha256(spec.read_bytes()).hexdigest()
    == "c975a1fa2a0fb66f033d81374467c086080c1a826fc4b9d08624448d463cbd6c"
)
for prefix, count in [("R", 30), ("I", 18)]:
    actual = set(re.findall(r"^\| (" + prefix + r"\d{2}) \|", text, re.M))
    assert actual == {f"{prefix}{x:02d}" for x in range(1, count + 1)}, (prefix, actual)
source = json.loads((folder / "SOURCE_TRACEABILITY.json").read_text())
count = 0
for doc in source["inputs"]:
    p = (folder / doc["path"]).resolve()
    raw = p.read_bytes()
    assert hashlib.sha256(raw).hexdigest() == doc["sha256"], p
    actual = [
        (n, int(m[1]), m[2])
        for n, line in enumerate(raw.decode().splitlines(), 1)
        if (m := re.match(r"^# (\d+)\. (.+)", line))
    ]
    assert len(actual) == doc["section_count"] == len(doc["sections"])
    for a, b in zip(actual, doc["sections"], strict=True):
        assert a == (b["line"], b["section"], b["title"])
        assert set(b["requirements"]) <= ids and b["requirements"]
    count += len(actual)
assert count == 372
coverage = json.loads((folder / "ARCHITECTURE_COVERAGE.json").read_text())
assert {row["requirement"] for row in coverage["requirements"]} == ids
sections = {int(x) for x in re.findall(r"^## (\d+)\.", arch.read_text(), re.M)}
decisions = set(
    re.findall(r"^\| (D\d{2}) \|", (folder / "03_DECISIONS_AND_TRADEOFFS.md").read_text(), re.M)
)
gates = set(
    re.findall(r"^\| (G\d{2})\b", (folder / "05_VALIDATION_AND_MIGRATION.md").read_text(), re.M)
)
assert decisions == {f"D{x:02d}" for x in range(1, 31)}
assert gates == {f"G{x:02d}" for x in range(1, 31)}
profiles = set(re.findall(r"^\| (P\d)\b", text, re.M))
assert profiles == {f"P{x}" for x in range(10)}
for row in coverage["requirements"]:
    assert set(row["architecture_sections"]) <= sections
    assert set(row["decisions"]) <= decisions
    assert set(row["validation_gates"]) <= gates
    assert f'<a id="{row["requirement"].lower()}"></a>' in text
# Coverage gates must really name every functional family, not only appear in the JSON.
gate_table = "\n".join(
    line
    for line in (folder / "05_VALIDATION_AND_MIGRATION.md").read_text().splitlines()
    if re.match(r"^\| G\d{2} ", line)
)
gate_families = set()
for first, last in re.findall(r"F(\d{2})\u2013F(\d{2})", gate_table):
    gate_families.update(f"F{x:02d}" for x in range(int(first), int(last) + 1))
gate_families.update(re.findall(r"F\d{2}", gate_table))
assert gate_families == ids
files = [
    *folder.glob("*.md"),
    root / "docs/adr/0021-facility-product-line.md",
    root / "docs/adr/0028-facilityos-reconciled-system-design.md",
]
# MedAPP's global documentation indexes are not owned by this checkout. Required
# local documents still fail on read; only explicitly indexed historic links may
# resolve outside the extracted document set.
external = json.loads((root / "docs/extraction/EXTERNAL_DOCUMENT_REFERENCES.json").read_text())["documents"]
external_links = 0
links = 0
diagrams = 0
for p in files:
    content = p.read_text()
    assert len(re.findall(r"^```", content, re.M)) % 2 == 0, ("fences", p)
    if p.parent == folder:
        assert set(re.findall(r"\bD\d{2}\b", content)) <= decisions, p
        assert set(re.findall(r"\bG\d{2}\b", content)) <= gates, p
        assert set(re.findall(r"\bP\d+\b", content)) <= profiles, p
        assert set(re.findall(r"\bF\d{2}\b", content)) <= ids, p
    for _label, target in re.findall(r"\[([^\]]+)\]\(([^)]+)\)", content):
        if re.match(r"^[a-z]+://", target):
            continue
        path, sep, anchor = target.partition("#")
        dest = (p.parent / path).resolve() if path else p
        if not dest.exists():
            relative = dest.relative_to(root).as_posix()
            record = external.get(relative)
            assert record and record.get("source_commit") and record.get("source_git_blob") and len(record.get("sha256", "")) == 64, ("unindexed external historical reference", p, target)
            external_links += 1
            continue
        if anchor.startswith("f") and re.match(r"^f\d{2}$", anchor):
            assert f'id="{anchor}"' in dest.read_text(), ("anchor", p, target)
        links += 1
    for block in re.findall(r"```mermaid\n(.*?)\n```", content, re.S):
        assert block.splitlines()[0].strip() in {
            "flowchart LR",
            "flowchart TB",
            "erDiagram",
            "sequenceDiagram",
            "stateDiagram-v2",
        }
        diagrams += 1
print(
    f"PASS: 372 input sections; 46 requirement/design/gate mappings; 30 reconciliation decisions; 18 invariants; 30 architecture decisions; 30 acceptance gates; {links} local links; {diagrams} diagram blocks with balanced fences. Mermaid rendering is not verified by this structural check."
)

print(f"Historical references indexed outside this checkout: {external_links}")
