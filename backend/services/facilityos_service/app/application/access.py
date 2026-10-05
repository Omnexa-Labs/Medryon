"""Live resource guards shared by command retries and operation lookups."""

from app.domain.errors import require

SCOPE_ACTIONS = {
    "encounter.start",
    "note.edit",
    "note.update",
    "note.freeze",
    "note.sign",
    "task.create",
    "handoff.offer",
    "visit.complete",
}


async def require_resource_access(records, member, action, record, *, scope_required=False):
    require(record.facility_id == member.facility_id, "resource_unavailable", 404)
    owns = scope_required or action in SCOPE_ACTIONS
    if action in {
        "observation.record",
        "allergy.record",
        "medication.record",
        "history.record",
        "condition.record",
        "chart.review",
    }:
        if member.role == "nurse":
            visit = (
                record if record.kind == "visit" else await records.get("visit", record.visit_id)
            )
            require(
                visit.status in {"registered", "active"} and visit.service == member.service,
                "resource_unavailable",
                404,
            )
        else:
            owns = True
    if action == "task.complete":
        require(record.owner_id == member.id, "resource_unavailable", 404)
        if record.status == "completed":
            visits = await records.accessible_visits(member, record.patient_id)
            require(any(v.id == record.visit_id for v in visits), "resource_unavailable", 404)
    if action == "handoff.accept":
        require(record.receiver_id == member.id, "resource_unavailable", 404)
        # The first acceptance precedes ownership; a replay must retain live scope.
        owns = record.status == "accepted"
    if owns:
        visit_id = record.id if record.kind == "visit" else record.visit_id
        scopes = await records.find(
            "scope",
            visit_id=visit_id,
            holder_id=member.id,
            facility_id=member.facility_id,
            ended_at=None,
        )
        require(bool(scopes), "resource_unavailable", 404)
