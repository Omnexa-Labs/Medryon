import asyncio
from datetime import timedelta
from types import SimpleNamespace

import jwt
import pytest
from app.composition import workspace
from app.domain.errors import RuleViolation
from app.domain.policies import ROLE_ACTIONS
from app.domain.records import identifier, now
from app.infrastructure.persistence.models import MembershipRow, Receipt
from app.infrastructure.persistence.repository import SqlRepository
from app.infrastructure.security.contexts import Contexts
from app.infrastructure.security.eligibility import SignedEligibilityVerifier
from app.infrastructure.workforce_timers import expire_due_members
from conftest import SECRET
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from shared.auth import issue_access_token
from sqlalchemy import select, update
from test_clinical_journey import intent, journey, sign

ROOT = "/v1/facilityos"


@pytest.fixture
def issuer(harness):
    key = Ed25519PrivateKey.generate()
    verifier = SignedEligibilityVerifier(
        {
            "test": key.public_key()
            .public_bytes(Encoding.PEM, PublicFormat.SubjectPublicKeyInfo)
            .decode()
        }
    )
    h = harness
    services = h.client._transport.app.state.services
    services.eligibility = verifier
    services.contexts = Contexts(
        h.sessions, services.tenants, {"synthetic-authority": "operator-owned"}
    )
    h.workspace = workspace(h.sessions, h.workspace.signing.signer, verifier)

    def assertion(member, **override):
        claims = {
            "iss": "medapp.provider-network",
            "aud": "medapp.facilityos.eligibility",
            "iat": now(),
            "nbf": now(),
            "exp": now() + timedelta(hours=1),
            "sub": member["subject"],
            "facility_id": member["facility_id"],
            "role": member["role"],
            "service": member["service"],
            "practitioner_id": identifier(),
            "reference": "SYNTHETIC-EVIDENCE",
            "sequence": 1,
            "status": "active",
            "actions": sorted(ROLE_ACTIONS[member["role"]]),
        }
        return jwt.encode({**claims, **override}, key, algorithm="EdDSA", headers={"kid": "test"})

    return SimpleNamespace(assertion=assertion, verifier=verifier)


async def invite(h, role="clinician", **extra):
    return (
        await h.command(
            "administrator",
            "member.invite",
            {
                "subject": identifier(),
                "display_name": "Synthetic invitee",
                "role": role,
                "service": "outpatient",
                "expires_at": now() + timedelta(days=2),
                **extra,
            },
        )
    )["resource"]


async def invited_session(h, member):
    auth = {
        "Authorization": "Bearer "
        + issue_access_token(
            subject=member["subject"], role="patient", secret=SECRET, session_id=identifier()
        )
    }
    grants = await h.client.get(ROOT + "/contexts", headers=auth)
    assert grants.status_code == 200, grants.text
    choice = await h.client.post(
        ROOT + "/contexts", headers=auth, json={"grant_id": grants.json()["items"][0]["id"]}
    )
    assert choice.status_code == 200, choice.text
    return {**auth, "X-Facility-Context": choice.json()["handle"]}


async def respond(h, member, headers, accept=True, key="accept"):
    return await h.client.post(
        ROOT + f"/members/{member['id']}/respond",
        headers={**headers, "Idempotency-Key": key, "If-Match": str(member["version"])},
        json={"accept": accept},
    )


async def test_invitation_acceptance_subject_binding_and_no_implicit_clinical_access(
    harness, issuer
):
    h = harness
    member = await invite(h)
    headers = await invited_session(h, member)
    assert (await h.client.get(ROOT + "/patients", headers=headers)).status_code == 403
    wrong = await respond(h, member, h.headers["registrar"])
    assert wrong.status_code == 404
    accepted = await respond(h, member, headers)
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["resource"]["on_duty"] is False
    assert accepted.json()["resource"]["privileges"] == []
    assert (await respond(h, member, headers)).json() == accepted.json()
    assert (await respond(h, member, headers, False)).status_code == 409
    assert (await h.client.get(ROOT + "/patients", headers=headers)).status_code == 403
    assert (
        await h.client.get(ROOT + "/administration/members", headers=headers)
    ).status_code == 403
    # Context discovery is retryable and never duplicates a membership/grant.
    assert (await h.client.get(ROOT + "/contexts", headers=headers)).status_code == 200


async def test_expired_and_declined_invitations_cannot_activate(harness, issuer):
    h = harness
    member = await invite(h)
    headers = await invited_session(h, member)
    async with h.sessions.begin() as session:
        await session.execute(
            update(MembershipRow)
            .where(MembershipRow.id == member["id"])
            .values(invitation_expires_at=now() - timedelta(seconds=1))
        )
    assert (await respond(h, member, headers)).status_code == 403
    assert not (await h.client.get(ROOT + "/contexts", headers=headers)).json()["items"]
    other = await invite(h, role="registrar")
    other_headers = await invited_session(h, other)
    assert (await respond(h, other, other_headers, False)).status_code == 200
    assert (await h.client.get(ROOT + "/patients", headers=other_headers)).status_code == 403


async def test_independent_credential_review_privilege_ceiling_and_duty(harness, issuer):
    h = harness
    member = await invite(h)
    headers = await invited_session(h, member)
    member = (await respond(h, member, headers)).json()["resource"]
    with pytest.raises(RuleViolation, match="reviewed_credential_required"):
        await h.command(
            "administrator",
            "member.privileges",
            {"privileges": ["note.sign"], "reason": "Synthetic"},
            member["id"],
            member["version"],
        )
    body = {
        "assertion": issuer.assertion(member),
        "evidence_reference": "private-evidence-reference",
        "decision": "approved",
        "reason": "Independent review",
    }
    with pytest.raises(RuleViolation, match="action_disallowed"):
        await h.command("administrator", "member.review", body, member["id"], member["version"])
    result = await h.command(
        "credential_reviewer", "member.review", body, member["id"], member["version"]
    )
    assert "assertion" not in result["resource"]
    assert result["resource"]["eligibility_snapshot"]["key_id"] == "test"
    assert result["resource"]["eligibility_snapshot"]["subject"] == member["subject"]
    async with h.sessions() as session:
        updated = await SqlRepository(session).get("membership", member["id"])
        assert updated.privileges == [] and not updated.on_duty
    with pytest.raises(RuleViolation, match="credential_version_stale"):
        await h.command("credential_reviewer", "member.review", body, member["id"], updated.version)
    granted = (
        await h.command(
            "administrator",
            "member.privileges",
            {"privileges": sorted(ROLE_ACTIONS["clinician"]), "reason": "Approved local scope"},
            member["id"],
            updated.version,
        )
    )["resource"]
    with pytest.raises(RuleViolation, match="reviewed_credential_required"):
        await h.command(
            "administrator",
            "member.duty",
            {"on_duty": True, "until": now() + timedelta(days=3), "reason": "Duty"},
            member["id"],
            granted["version"],
        )
    await h.command(
        "administrator",
        "member.duty",
        {"on_duty": True, "until": now() + timedelta(minutes=30), "reason": "Duty"},
        member["id"],
        granted["version"],
    )
    assert (await h.client.get(ROOT + "/patients", headers=headers)).status_code == 200
    async with h.sessions() as session:
        receipts = (await session.scalars(select(Receipt))).all()
        assert all(body["assertion"] not in str(r.response) for r in receipts)


async def test_assertion_signature_bindings_versions_and_self_review(harness, issuer):
    h = harness
    m = h.members["clinician"]
    from dataclasses import asdict

    member = asdict(m)
    base = {"evidence_reference": "private-reference", "decision": "approved", "reason": "Review"}
    for claims in (
        {"sub": identifier()},
        {"facility_id": identifier()},
        {"service": "another"},
        {"role": "nurse"},
    ):
        with pytest.raises(RuleViolation, match="credential_binding_mismatch"):
            await h.command(
                "credential_reviewer",
                "member.review",
                {**base, "assertion": issuer.assertion(member, **claims)},
                m.id,
                m.version,
            )
    for claims in (
        {"exp": now() - timedelta(seconds=1)},
        {"aud": "wrong"},
        {"iss": "wrong"},
        {"exp": now() + timedelta(days=3)},
    ):
        with pytest.raises(RuleViolation):
            issuer.verifier.verify(issuer.assertion(member, **claims))
    forged = jwt.encode(
        {"sub": m.subject},
        "untrusted-test-only-key-at-least-32-bytes",
        algorithm="HS256",
        headers={"kid": "test"},
    )
    with pytest.raises(RuleViolation):
        issuer.verifier.verify(forged)
    with pytest.raises(RuleViolation, match="credential_not_active"):
        await h.command(
            "credential_reviewer",
            "member.review",
            {**base, "assertion": issuer.assertion(member, status="suspended")},
            m.id,
            m.version,
        )
    # A second membership of the same human must not bypass self-administration.
    async with h.sessions.begin() as session:
        await session.execute(
            update(MembershipRow)
            .where(MembershipRow.id == m.id)
            .values(subject=h.members["credential_reviewer"].subject)
        )
    with pytest.raises(RuleViolation, match="self_administration_disallowed"):
        await h.command(
            "credential_reviewer",
            "member.review",
            {**base, "assertion": issuer.assertion(member)},
            m.id,
            m.version,
        )


async def test_suspension_revokes_live_context_and_keeps_open_work_until_acceptance(harness):
    h = harness
    patient, visit, _scope, _encounter, _draft = await journey(h)
    _task = (
        await h.command(
            "clinician",
            "task.create",
            {"title": "Review result", "due_at": now() + timedelta(hours=1)},
            visit["id"],
            2,
        )
    )["resource"]
    member = h.members["clinician"]
    await h.command(
        "administrator",
        "member.status",
        {"status": "suspended", "reason": "Immediate access restriction"},
        member.id,
        member.version,
    )
    assert (
        await h.client.get(
            ROOT + f"/patients/{patient['id']}/chart", headers=h.headers["clinician"]
        )
    ).status_code == 403
    cases = await h.workspace.administration.coverage(h.actors["cover"])
    case = cases["items"][0]
    assert case["scope_count"] == 1 and case["task_count"] == 1
    assert "patient_id" not in case
    accepted = await h.command(
        "cover", "coverage.accept", target=case["id"], version=case["version"], key="coverage"
    )
    assert (
        await h.command(
            "cover", "coverage.accept", target=case["id"], version=case["version"], key="coverage"
        )
        == accepted
    )
    chart = await h.workspace.queries.chart(h.actors["cover"], patient["id"])
    assert chart["drafts"][0]["status"] == "retained_after_reassignment"
    assert chart["encounters"][0]["status"] == "interrupted"
    assert chart["tasks"][0]["owner_id"] == h.members["cover"].id
    assert chart["scopes"][0]["holder_id"] == h.members["cover"].id
    with pytest.raises(RuleViolation, match="signed_documentation_required"):
        await h.command("cover", "visit.complete", {"disposition": "Done"}, visit["id"], 2)
    assert not (await h.workspace.administration.coverage(h.actors["cover"]))["items"]


async def test_status_self_change_termination_and_last_admin_are_guarded(harness):
    h = harness
    admin = h.members["administrator"]
    with pytest.raises(RuleViolation, match="self_administration_disallowed"):
        await h.command(
            "administrator",
            "member.status",
            {"status": "terminated", "reason": "Testing"},
            admin.id,
            1,
        )
    m = h.members["clinician"]
    await h.command(
        "administrator", "member.status", {"status": "terminated", "reason": "Departure"}, m.id, 1
    )
    with pytest.raises(RuleViolation, match="invalid_membership_transition"):
        await h.command(
            "administrator", "member.status", {"status": "active", "reason": "Restore"}, m.id, 2
        )
    assert (
        await h.client.get(ROOT + "/patients", headers=h.headers["administrator"])
    ).status_code == 403


async def test_expiry_timer_retains_coverage_once_and_runtime_denies_before_timer(harness):
    h = harness
    await journey(h)
    async with h.sessions.begin() as session:
        await session.execute(
            update(MembershipRow)
            .where(MembershipRow.id == h.members["clinician"].id)
            .values(duty_until=now() - timedelta(seconds=1))
        )
    assert (
        await h.client.get(ROOT + "/patients", headers=h.headers["clinician"])
    ).status_code == 403
    assert await expire_due_members(h.sessions, "synthetic-authority") == 1
    assert await expire_due_members(h.sessions, "synthetic-authority") == 0
    assert len((await h.workspace.administration.coverage(h.actors["administrator"]))["items"]) == 1


async def test_configuration_versions_service_guards_and_cross_facility_denial(harness):
    h = harness
    config = await h.workspace.administration.configuration(h.actors["administrator"])
    service = config["services"][0]
    with pytest.raises(RuleViolation, match="service_has_duty_holders"):
        await h.command(
            "administrator",
            "service.update",
            {"display_name": "Outpatient", "unit_id": service["unit_id"], "active": False},
            service["id"],
            1,
        )
    with pytest.raises(RuleViolation, match="unit_has_active_services"):
        await h.command(
            "administrator",
            "unit.update",
            {"display_name": "General", "active": False},
            service["unit_id"],
            1,
        )
    unit = (
        await h.command(
            "administrator", "unit.create", {"code": "unit2", "display_name": "Second location"}
        )
    )["resource"]
    await h.command(
        "administrator", "unit.update", {"display_name": "New name", "active": True}, unit["id"], 1
    )
    with pytest.raises(RuleViolation, match="version_conflict"):
        await h.command(
            "administrator",
            "unit.update",
            {"display_name": "Stale name", "active": True},
            unit["id"],
            1,
        )
    from app.domain.administration import Unit

    async with h.sessions.begin() as session:
        alien = Unit(facility_id=identifier(), code="alien", display_name="Other facility")
        await SqlRepository(session).save(alien, new=True)
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.command(
            "administrator",
            "service.create",
            {"code": "alien", "display_name": "Cross facility", "unit_id": alien.id},
        )


async def test_signing_rechecks_suspension_after_external_signer(harness):
    h = harness
    _, _, _, _, draft = await journey(h)
    frozen = await intent(h, draft)
    entered = asyncio.Event()
    release = asyncio.Event()
    original = h.workspace.signing.signer.sign

    async def slow(hash):
        entered.set()
        await release.wait()
        return await original(hash)

    h.workspace.signing.signer.sign = slow
    running = asyncio.create_task(sign(h, frozen))
    await asyncio.wait_for(entered.wait(), 5)
    await h.command(
        "administrator",
        "member.status",
        {"status": "suspended", "reason": "Immediate restriction"},
        h.members["clinician"].id,
        1,
    )
    release.set()
    with pytest.raises(RuleViolation, match="membership_inactive"):
        await running


async def test_administration_http_contract_and_service_scoped_nursing(harness):
    h = harness
    headers = {**h.headers["administrator"], "Idempotency-Key": "http-unit"}
    response = await h.client.post(
        ROOT + "/administration/units",
        headers=headers,
        json={"code": "remote", "display_name": "Remote unit"},
    )
    assert response.status_code == 201, response.text
    unit = response.json()["resource"]
    patch = await h.client.patch(
        ROOT + f"/administration/units/{unit['id']}",
        headers=headers,
        json={"display_name": "Changed", "active": True},
    )
    assert patch.status_code == 428
    bad = await h.client.post(
        ROOT + "/administration/members",
        headers=headers,
        json={
            "subject": identifier(),
            "display_name": "Test",
            "role": "superuser",
            "service": "outpatient",
            "expires_at": (now() + timedelta(days=1)).isoformat(),
        },
    )
    assert bad.status_code == 422
    patient = (
        await h.command(
            "registrar",
            "patient.register",
            {"mrn": "OTHER", "display_name": "Synthetic other service"},
        )
    )["resource"]
    await h.command(
        "administrator",
        "service.create",
        {"code": "other", "display_name": "Other service", "unit_id": unit["id"]},
    )
    visit = (
        await h.command(
            "registrar",
            "visit.create",
            {"patient_id": patient["id"], "service": "other", "reason": "Synthetic"},
        )
    )["resource"]
    assert not (await h.client.get(ROOT + "/patients", headers=h.headers["nurse"])).json()["items"]
    response = await h.client.post(
        ROOT + f"/visits/{visit['id']}/observations",
        headers={**h.headers["nurse"], "Idempotency-Key": "wrong-service", "If-Match": "1"},
        json={
            "concept": "heart_rate",
            "unit": "/min",
            "value": "72",
            "effective_at": now().isoformat(),
        },
    )
    assert response.status_code == 404
    roster = await h.client.get(ROOT + "/workforce", headers=h.headers["registrar"])
    assert {s["code"] for s in roster.json()["services"]} == {"outpatient", "other", "laboratory"}


async def test_revocation_serializes_with_pending_assignment(harness, postgres_only):
    h = harness
    from app.infrastructure.persistence.uow import SqlUnitOfWork

    patient = (
        await h.command(
            "registrar", "patient.register", {"mrn": "RACE", "display_name": "Synthetic"}
        )
    )["resource"]
    visit = (
        await h.command(
            "registrar",
            "visit.create",
            {"patient_id": patient["id"], "service": "outpatient", "reason": "Synthetic"},
        )
    )["resource"]
    async with SqlUnitOfWork(h.sessions) as uow:
        await uow.check_authority(h.actors["administrator"])
        await uow.lock_facility(h.actors["administrator"].facility_id, exclusive=True)
        assigning = asyncio.create_task(
            h.command(
                "registrar",
                "visit.assign",
                {"receiver_id": h.members["clinician"].id},
                visit["id"],
                1,
            )
        )
        await asyncio.sleep(0.05)
        assert not assigning.done()
        member = await uow.records.get("membership", h.members["clinician"].id)
        member.active = False
        member.status = "suspended"
        member.version += 1
        await uow.records.save(member)
    with pytest.raises(RuleViolation, match="professional_eligibility_unavailable"):
        await asyncio.wait_for(assigning, 5)


async def test_credential_renewal_preserves_current_duty_but_restriction_creates_coverage(
    harness, issuer
):
    from dataclasses import asdict

    h = harness
    await journey(h)
    member = asdict(h.members["clinician"])
    body = {
        "assertion": issuer.assertion(member),
        "evidence_reference": "private-reference",
        "decision": "approved",
        "reason": "Credential renewal",
    }
    await h.command("credential_reviewer", "member.review", body, member["id"], 1)
    async with h.sessions() as session:
        updated = await SqlRepository(session).get("membership", member["id"])
    assert updated.on_duty and updated.duty_until <= h.members["clinician"].eligible_until
    assert not (await h.workspace.administration.coverage(h.actors["administrator"]))["items"]
    restricted = issuer.assertion(
        member, sequence=2, practitioner_id=updated.practitioner_id, actions=["chart.read"]
    )
    await h.command(
        "credential_reviewer", "member.review", {**body, "assertion": restricted}, member["id"], 2
    )
    assert len((await h.workspace.administration.coverage(h.actors["administrator"]))["items"]) == 1
    assert (
        await h.client.get(ROOT + "/patients", headers=h.headers["clinician"])
    ).status_code == 403


async def test_review_history_pages_do_not_repeat_or_drop_evidence(harness):
    from app.domain.administration import CredentialReview

    h = harness
    member = h.members["clinician"]
    async with h.sessions.begin() as session:
        repo = SqlRepository(session)
        for sequence in range(3):
            await repo.save(
                CredentialReview(
                    facility_id=member.facility_id,
                    membership_id=member.id,
                    reviewer_id=h.members["credential_reviewer"].id,
                    evidence_reference="synthetic",
                    decision="rejected",
                    reason="Synthetic record",
                    assertion_hash="0" * 64,
                    issuer="synthetic",
                    sequence=sequence + 1,
                ),
                new=True,
            )
    first = await h.workspace.administration.detail(h.actors["administrator"], member.id, limit=2)
    second = await h.workspace.administration.detail(
        h.actors["administrator"], member.id, after=first["reviews_next_cursor"], limit=2
    )
    ids = [r["id"] for r in first["reviews"] + second["reviews"]]
    assert len(ids) == len(set(ids)) == 3
    assert second["reviews_next_cursor"] is None
