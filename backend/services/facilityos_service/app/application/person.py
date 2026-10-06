"""Records decided to describe one person. Evidence stays on its own record; views combine."""

from app.domain.errors import require

MAX_PERSON_RECORDS = 10


async def person_ids(records, patient_ids) -> list[str]:
    """The given records with every record merged into or with them, in lock order."""
    seen, frontier = set(), list(patient_ids)
    while frontier:
        id = frontier.pop()
        if id in seen:
            continue
        seen.add(id)
        require(len(seen) <= MAX_PERSON_RECORDS, "identity_group_too_large", 409)
        patient = await records.get("patient", id)
        if patient.duplicate_of:
            frontier.append(patient.duplicate_of)
        frontier += [p.id for p in await records.find("patient", duplicate_of=id)]
    return sorted(seen)
