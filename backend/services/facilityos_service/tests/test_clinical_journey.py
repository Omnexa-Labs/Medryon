import asyncio
from datetime import timedelta

import pytest
from app.domain.errors import RuleViolation
from app.domain.records import now
from app.infrastructure.persistence.models import (
    Audit,
    DraftRow,
    MembershipRow,
    Outbox,
    Receipt,
    ScopeRow,
    SignedNoteRow,
    TaskRow,
)
from sqlalchemy import func, select, update


async def journey(h):
    patient = (
        await h.command(
            "registrar", "patient.register", {"mrn": "TEST-1", "display_name": "Synthetic Patient"}
        )
    )["resource"]
    visit = (
        await h.command(
            "registrar",
            "visit.create",
            {"patient_id": patient["id"], "service": "outpatient", "reason": "Synthetic"},
        )
    )["resource"]
    scope = (
        await h.command(
            "registrar", "visit.assign", {"receiver_id": h.members["clinician"].id}, visit["id"], 1
        )
    )["resource"]
    encounter = (await h.command("clinician", "encounter.start", target=visit["id"], version=2))[
        "resource"
    ]
    draft = (
        await h.command(
            "clinician",
            "note.edit",
            {"content": "Synthetic reviewed documentation"},
            encounter["id"],
            1,
        )
    )["resource"]
    return patient, visit, scope, encounter, draft


async def intent(h, draft):
    return (
        await h.command("clinician", "note.freeze", target=draft["id"], version=draft["version"])
    )["resource"]


async def sign(h, frozen, key=None):
    return await h.command(
        "clinician",
        "note.sign",
        {"challenge": frozen["challenge"], "professional_confirmation": True},
        frozen["id"],
        frozen["version"],
        key,
    )


async def test_unlinked_walkin_to_signed_outcome_and_owned_followup(harness):
    h = harness
    patient, visit, _scope, _encounter, draft = await journey(h)
    await h.command(
        "nurse",
        "observation.record",
        {"concept": "temperature", "value": "36.8", "unit": "Cel", "effective_at": now()},
        visit["id"],
        2,
    )
    frozen = await intent(h, draft)
    response = await sign(h, frozen, "signed-once")
    assert response == await sign(h, frozen, "signed-once")
    assert response["resource"]["content"] == draft["content"]
    assert response["resource"]["signing_scheme"] == "synthetic_test_attestation"
    task = await h.command(
        "clinician",
        "task.create",
        {"title": "Review continuing care", "due_at": now() + timedelta(days=1)},
        visit["id"],
        2,
    )
    completed = await h.command(
        "clinician",
        "visit.complete",
        {"disposition": "Synthetic completed care with owned follow-up"},
        visit["id"],
        2,
    )
    assert completed["resource"]["status"] == "completed"
    assert task["resource"]["owner_id"] == h.members["clinician"].id
    chart = await h.workspace.queries.chart(h.actors["clinician"], patient["id"])
    assert len(chart["signed_notes"]) == 1
    assert len(chart["observations"]) == 1
    work = await h.workspace.queries.work(h.actors["clinician"], after=None, limit=20)
    assert work["items"][0]["id"] == task["resource"]["id"]
    async with h.sessions() as session:
        receipts = await session.scalar(select(func.count()).select_from(Receipt))
        assert receipts == await session.scalar(
            select(func.count()).select_from(Audit).where(~Audit.action.like("query.%"))
        )
        assert receipts == await session.scalar(select(func.count()).select_from(Outbox))


async def test_scope_filters_direct_chart_and_operation_replay(harness):
    h = harness
    patient, _visit, _scope, _encounter, draft = await journey(h)
    assert (await h.workspace.queries.patients(h.actors["cover"], after=None, limit=20))[
        "items"
    ] == []
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.workspace.queries.chart(h.actors["cover"], patient["id"])
    with pytest.raises(RuleViolation, match="action_disallowed"):
        await h.workspace.queries.chart(h.actors["administrator"], patient["id"])
    nurse_chart = await h.workspace.queries.chart(h.actors["nurse"], patient["id"])
    assert nurse_chart["drafts"] == []
    frozen = await intent(h, draft)
    receipt = await sign(h, frozen, "replay-revoked")
    async with h.sessions.begin() as session:
        await session.execute(
            update(MembershipRow)
            .where(MembershipRow.id == h.members["clinician"].id)
            .values(active=False, version=2)
        )
    with pytest.raises(RuleViolation, match="membership_inactive"):
        await sign(h, frozen, "replay-revoked")
    with pytest.raises(RuleViolation, match="membership_inactive"):
        await h.workspace.queries.operation(h.actors["clinician"], receipt["operation_id"])


@pytest.mark.parametrize("change", ["draft", "observation", "credential"])
async def test_sign_finalization_rejects_changed_review_context(harness, change):
    h = harness
    _patient, visit, _scope, _encounter, draft = await journey(h)
    frozen = await intent(h, draft)
    if change == "draft":
        await h.command(
            "clinician", "note.update", {"content": "Changed after review"}, draft["id"], 1
        )
    elif change == "observation":
        await h.command(
            "nurse",
            "observation.record",
            {"concept": "temperature", "value": "37", "unit": "Cel", "effective_at": now()},
            visit["id"],
            2,
        )
    else:
        async with h.sessions.begin() as session:
            await session.execute(
                update(MembershipRow)
                .where(MembershipRow.id == h.members["clinician"].id)
                .values(version=2, credential_version="synthetic-v2")
            )
    with pytest.raises(RuleViolation, match="sign_context_changed"):
        await sign(h, frozen)
    async with h.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(SignedNoteRow)) == 0
        assert (await session.get(DraftRow, draft["id"])).status == "draft"


async def test_signer_io_outside_transaction_and_final_revocation(harness):
    h = harness
    _patient, _visit, _scope, _encounter, draft = await journey(h)
    frozen = await intent(h, draft)
    original = h.workspace.signing.signer.sign

    async def signing_then_revoke(payload):
        async with h.sessions.begin() as session:
            await session.execute(
                update(MembershipRow)
                .where(MembershipRow.id == h.members["clinician"].id)
                .values(active=False)
            )
        return await original(payload)

    h.workspace.signing.signer.sign = signing_then_revoke
    with pytest.raises(RuleViolation, match="membership_inactive"):
        await sign(h, frozen)


async def test_handoff_atomic_owner_change_and_stale_offer(harness):
    h = harness
    patient, visit, scope, _encounter, draft = await journey(h)
    await sign(h, await intent(h, draft))
    task = (
        await h.command(
            "clinician",
            "task.create",
            {"title": "Owned follow-up", "due_at": now()},
            visit["id"],
            2,
        )
    )["resource"]
    offered = (
        await h.command(
            "clinician",
            "handoff.offer",
            {"receiver_id": h.members["cover"].id, "summary": "Synthetic summary"},
            scope["id"],
            1,
        )
    )["resource"]
    assert (await h.workspace.queries.patients(h.actors["cover"], after=None, limit=20))[
        "items"
    ] == []
    accepted = await h.command(
        "cover", "handoff.accept", target=offered["id"], version=1, key="accept-once"
    )
    assert accepted == await h.command(
        "cover", "handoff.accept", target=offered["id"], version=1, key="accept-once"
    )
    async with h.sessions() as session:
        assert (await session.get(ScopeRow, scope["id"])).holder_id == h.members["cover"].id
        assert (await session.get(TaskRow, task["id"])).owner_id == h.members["cover"].id
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.workspace.queries.chart(h.actors["clinician"], patient["id"])
    assert (await h.workspace.queries.chart(h.actors["cover"], patient["id"]))["patient"][
        "id"
    ] == patient["id"]


async def test_exact_payload_idempotency_and_version_conflict(harness):
    h = harness
    first = await h.command(
        "registrar", "patient.register", {"mrn": "SAME", "display_name": "Synthetic"}, key="same"
    )
    assert first == await h.command(
        "registrar", "patient.register", {"mrn": "SAME", "display_name": "Synthetic"}, key="same"
    )
    with pytest.raises(RuleViolation, match="idempotency_payload_conflict"):
        await h.command(
            "registrar", "patient.register", {"mrn": "SAME", "display_name": "Changed"}, key="same"
        )
    _patient, _visit, _scope, _encounter, draft = await journey(h)
    with pytest.raises(RuleViolation, match="version_conflict"):
        await h.command("clinician", "note.update", {"content": "Changed"}, draft["id"], 99)


async def test_receipt_requires_original_visit_scope_even_with_another_visit(harness):
    h = harness
    patient, _visit, scope, _encounter, draft = await journey(h)
    signed = await sign(h, await intent(h, draft), "original-sign")
    other_visit = (
        await h.command(
            "registrar",
            "visit.create",
            {
                "patient_id": patient["id"],
                "service": "outpatient",
                "reason": "Later visit",
            },
        )
    )["resource"]
    await h.command(
        "registrar",
        "visit.assign",
        {"receiver_id": h.members["clinician"].id},
        other_visit["id"],
        1,
    )
    offered = (
        await h.command(
            "clinician",
            "handoff.offer",
            {
                "receiver_id": h.members["cover"].id,
                "summary": "Transfer first visit",
            },
            scope["id"],
            1,
        )
    )["resource"]
    await h.command("cover", "handoff.accept", target=offered["id"], version=1)
    chart = await h.workspace.queries.chart(h.actors["clinician"], patient["id"])
    assert [v["id"] for v in chart["visits"]] == [other_visit["id"]]
    assert chart["signed_notes"] == []
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.workspace.queries.operation(h.actors["clinician"], signed["operation_id"])


async def test_task_retry_and_receipt_follow_current_owner(harness):
    h = harness
    _patient, visit, _scope, _encounter, _draft = await journey(h)
    task = (
        await h.command(
            "clinician",
            "task.create",
            {
                "title": "Owned task",
                "due_at": now(),
            },
            visit["id"],
            2,
        )
    )["resource"]
    result = await h.command(
        "clinician",
        "task.complete",
        {"evidence": "Synthetic evidence"},
        task["id"],
        1,
        "complete-once",
    )
    # Administrative reassignment must revoke access to the old evidence receipt.
    async with h.sessions.begin() as session:
        await session.execute(
            update(TaskRow).where(TaskRow.id == task["id"]).values(owner_id=h.members["cover"].id)
        )
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.command(
            "clinician",
            "task.complete",
            {"evidence": "Synthetic evidence"},
            task["id"],
            1,
            "complete-once",
        )
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.workspace.queries.operation(h.actors["clinician"], result["operation_id"])


async def test_signing_review_binds_institutional_approval_and_key(harness):
    h = harness
    _patient, _visit, _scope, _encounter, draft = await journey(h)
    frozen = await intent(h, draft)
    signer = h.workspace.signing.signer
    signer.approval_reference = "SYNTHETIC_CHANGED_APPROVAL"
    with pytest.raises(RuleViolation, match="signing_authority_changed"):
        await sign(h, frozen)
    fresh = await intent(h, draft)
    note = (await sign(h, fresh))["resource"]
    assert note["signing_approval_reference"] == "SYNTHETIC_CHANGED_APPROVAL"
    assert note["signing_key_id"] == frozen["signing_key_id"]


async def test_signed_receipt_recovers_when_the_signer_is_unavailable(harness):
    h = harness
    _patient, _visit, _scope, _encounter, draft = await journey(h)
    frozen = await intent(h, draft)
    committed = await sign(h, frozen, "recover-without-key-service")

    async def unavailable(_payload):
        raise AssertionError("Receipt recovery must not contact the signer")

    h.workspace.signing.signer.sign = unavailable
    assert committed == await sign(h, frozen, "recover-without-key-service")


async def test_handoff_does_not_orphan_unfinished_documentation(harness):
    h = harness
    _patient, _visit, scope, _encounter, _draft = await journey(h)
    with pytest.raises(RuleViolation, match="handoff_documentation_required"):
        await h.command(
            "clinician",
            "handoff.offer",
            {
                "receiver_id": h.members["cover"].id,
                "summary": "Premature transfer",
            },
            scope["id"],
            1,
        )
    async with h.sessions() as session:
        assert (await session.get(ScopeRow, scope["id"])).holder_id == h.members["clinician"].id


async def test_completed_tasks_do_not_keep_a_transferred_chart_or_receipt_visible(harness):
    h = harness
    patient, visit, scope, _encounter, draft = await journey(h)
    await sign(h, await intent(h, draft))
    task = (
        await h.command(
            "clinician",
            "task.create",
            {
                "title": "Already completed work",
                "due_at": now(),
            },
            visit["id"],
            2,
        )
    )["resource"]
    completed = await h.command(
        "clinician",
        "task.complete",
        {"evidence": "Synthetic completion"},
        task["id"],
        1,
        "complete-before-transfer",
    )
    offered = (
        await h.command(
            "clinician",
            "handoff.offer",
            {
                "receiver_id": h.members["cover"].id,
                "summary": "Completed documentation",
            },
            scope["id"],
            1,
        )
    )["resource"]
    await h.command("cover", "handoff.accept", target=offered["id"], version=1)
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.workspace.queries.chart(h.actors["clinician"], patient["id"])
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.workspace.queries.operation(h.actors["clinician"], completed["operation_id"])


async def test_eligibility_is_rechecked_after_lock_wait_before_effect(harness, monkeypatch):
    import app.application.commands as boundary

    h = harness
    _patient, visit, _scope, _encounter, _draft = await journey(h)
    times = iter([now(), now() + timedelta(hours=2)])
    monkeypatch.setattr(boundary, "now", lambda: next(times))
    with pytest.raises(RuleViolation, match="professional_eligibility_unavailable"):
        await h.command(
            "clinician",
            "task.create",
            {"title": "Past eligibility", "due_at": now()},
            visit["id"],
            2,
        )
    async with h.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(TaskRow)) == 0


async def test_complete_requires_signed_docs_and_preserves_amendment(harness):
    h = harness
    patient, visit, _scope, encounter, draft = await journey(h)
    with pytest.raises(RuleViolation, match="signed_documentation_required"):
        await h.command("clinician", "visit.complete", {"disposition": "Done"}, visit["id"], 2)
    first = (await sign(h, await intent(h, draft)))["resource"]
    amendment = (
        await h.command(
            "clinician",
            "note.edit",
            {"content": "Linked correction", "amends_id": first["id"]},
            encounter["id"],
            2,
        )
    )["resource"]
    second = (await sign(h, await intent(h, amendment)))["resource"]
    assert second["amends_id"] == first["id"]
    chart = await h.workspace.queries.chart(h.actors["clinician"], patient["id"])
    assert len(chart["signed_notes"]) == 2


async def test_cross_patient_amendment_cannot_create_chart_record(harness):
    h = harness
    _patient, _visit, _scope, _encounter, draft = await journey(h)
    first = (await sign(h, await intent(h, draft)))["resource"]
    other = (
        await h.command(
            "registrar", "patient.register", {"mrn": "OTHER", "display_name": "Other synthetic"}
        )
    )["resource"]
    v = (
        await h.command(
            "registrar",
            "visit.create",
            {"patient_id": other["id"], "service": "outpatient", "reason": "Other"},
        )
    )["resource"]
    await h.command(
        "registrar", "visit.assign", {"receiver_id": h.members["clinician"].id}, v["id"], 1
    )
    e = (await h.command("clinician", "encounter.start", target=v["id"], version=2))["resource"]
    with pytest.raises(RuleViolation, match="patient_context_mismatch"):
        await h.command(
            "clinician",
            "note.edit",
            {"content": "Wrong chart", "amends_id": first["id"]},
            e["id"],
            1,
        )


async def test_postgres_concurrent_duplicate_patient_has_one_effect(harness, postgres_only):
    h = harness

    async def submit():
        return await h.command(
            "registrar",
            "patient.register",
            {"mrn": "CONCURRENT", "display_name": "Synthetic"},
            key="concurrent",
        )

    results = await asyncio.gather(submit(), submit())
    assert results[0] == results[1]
    async with h.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(Receipt)) == 1


async def test_postgres_sign_intent_race_issues_once(harness, postgres_only):
    h = harness
    _patient, _visit, _scope, _encounter, draft = await journey(h)
    frozen = await intent(h, draft)
    results = await asyncio.gather(
        sign(h, frozen, "race-a"), sign(h, frozen, "race-b"), return_exceptions=True
    )
    assert sum(isinstance(r, RuleViolation) for r in results) == 1
    async with h.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(SignedNoteRow)) == 1
