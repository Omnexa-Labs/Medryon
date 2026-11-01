"""Account deletion: POST /internal/accounts/{user_id}/purge (user_service only).

The departing account is a clinician of the synthetic facility (with open work and an
inbox) and, separately, the MedApp account holder linked to a patient's chart.
"""

from datetime import timedelta
from uuid import uuid4

import pytest
from app.application.erasure import DELETED_NAME, ERASURE_ACTOR, erased_subject
from app.domain.errors import RuleViolation
from app.domain.records import identifier, now
from app.infrastructure.persistence.control import ContextGrant, FacilityContext, LinkAttempt
from app.infrastructure.persistence.escalation_models import NotificationRow
from app.infrastructure.persistence.frontdoor_models import PatientLinkRow
from app.infrastructure.persistence.models import Audit, MembershipRow
from conftest import SECRET
from shared.auth import issue_access_token, issue_service_token
from shared.erasure import REQUEST_ID_HEADER, is_fenced, verify_receipt
from sqlalchemy import func, select
from test_clinical_journey import journey
from test_front_door import register

ROOT = "/v1/facilityos"


def path(subject):
    return f"/internal/accounts/{subject}/purge"


def service(name="user_service"):
    return {"Authorization": "Bearer " + issue_service_token(service=name, secret=SECRET)}


async def count(h, model, *where):
    async with h.sessions() as session:
        return await session.scalar(select(func.count()).select_from(model).where(*where))


async def linked_holder(h):
    """A MedApp account confirmed as the holder of a patient's chart."""
    patient = await register(h, "E-1", "Linked Person", date_of_birth="1990-01-01")
    code = (await h.command("registrar", "link.request", target=patient["id"], version=1))[
        "link_code"
    ]
    holder = str(uuid4())
    token = issue_access_token(subject=holder, role="patient", secret=SECRET)
    done = await h.client.post(
        ROOT + "/me/links/confirm",
        headers={"Authorization": "Bearer " + token},
        json={"code": code},
    )
    assert done.status_code == 200, done.text
    return holder, patient


async def test_purge_deidentifies_the_member_and_answers_a_receipt(harness):
    h = harness
    _patient, visit, _scope, _encounter, _draft = await journey(h)
    await h.command(
        "clinician",
        "task.create",
        {"title": "Review result", "due_at": now() + timedelta(hours=1)},
        visit["id"],
        2,
    )
    member = h.members["clinician"]
    async with h.sessions.begin() as session:
        session.add(
            NotificationRow(
                id=identifier(),
                version=1,
                facility_id=member.facility_id,
                recipient_id=member.id,
                category="task_overdue",
                service="outpatient",
                reference_kind="task",
                reference_id=identifier(),
                created_at=now(),
            )
        )
        session.add(LinkAttempt(subject=member.subject, attempts=1, window_started_at=now()))
    before_audit = await count(h, Audit, Audit.actor == member.subject)
    assert before_audit > 0

    request_id = uuid4()
    response = await h.client.post(
        path(member.subject), headers={**service(), REQUEST_ID_HEADER: str(request_id)}
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["user_id"] == member.subject and body["request_id"] == str(request_id)
    claims = verify_receipt(
        body["receipt"],
        participant="facilityos_service",
        subject_id=member.subject,
        request_id=request_id,
        secret=SECRET,
    )
    assert claims["deleted"] == body["deleted"]
    assert body["deleted"]["memberships_deidentified"] == 1
    assert body["deleted"]["context_grants"] == 1 and body["deleted"]["facility_contexts"] >= 1
    assert body["deleted"]["link_attempts"] == 1 and body["deleted"]["notifications"] == 1
    assert {r["category"] for r in claims["retained"]} >= {
        "erasure_fence",
        "immutable_clinical_audit",
    }

    async with h.sessions() as session:
        assert await is_fenced(session, member.subject)
        row = await session.get(MembershipRow, member.id)
        # Kept for the clinical evidence that points at it, without the person.
        assert row.subject == erased_subject(member.id) and row.display_name == DELETED_NAME
        assert row.practitioner_id is None and row.credential_reference is None
        assert not row.active and not row.on_duty and row.privileges == []
        assert (row.status, row.status_reason) == ("terminated", "account_erased")
        for model in (ContextGrant, FacilityContext, LinkAttempt):
            assert (
                await session.scalar(
                    select(func.count()).select_from(model).where(model.subject == member.subject)
                )
                == 0
            )
        assert (
            await session.scalar(
                select(func.count())
                .select_from(MembershipRow)
                .where(MembershipRow.subject == member.subject)
            )
            == 0
        )
        # The facility sees the erasure in its audit, by a neutral actor.
        erased = (
            await session.scalars(select(Audit).where(Audit.action == "membership.erase"))
        ).all()
        assert [(a.actor, a.resource_id) for a in erased] == [(ERASURE_ACTOR, member.id)]
    # The clinical audit of what the member did is immutable evidence: kept as recorded.
    assert await count(h, Audit, Audit.actor == member.subject) == before_audit
    # Open work went to a coverage case, as on any termination.
    cases = await h.workspace.administration.coverage(h.actors["cover"])
    assert cases["items"] and cases["items"][0]["task_count"] == 1

    again = await h.client.post(path(member.subject), headers=service())
    assert again.status_code == 200, again.text
    assert set(again.json()["deleted"].values()) == {0}


async def test_purge_ends_the_holders_patient_link(harness):
    h = harness
    holder, patient = await linked_holder(h)
    response = await h.client.post(path(holder), headers=service())
    assert response.status_code == 200, response.text
    assert response.json()["deleted"]["patient_links_ended"] == 1
    async with h.sessions() as session:
        link = await session.scalar(
            select(PatientLinkRow).where(PatientLinkRow.patient_id == patient["id"])
        )
        assert (link.status, link.medapp_subject, link.ended_by) == (
            "ended",
            None,
            "account_erasure",
        )
    detail = await h.workspace.frontdoor.identity(h.actors["registrar"], patient["id"])
    assert [entry["status"] for entry in detail["links"]] == ["ended"]


async def test_after_the_purge_the_old_token_and_context_are_refused(harness):
    h = harness
    member = h.members["nurse"]
    old_context = h.headers["nurse"]
    assert (await h.client.get(ROOT + "/contexts", headers=old_context)).status_code == 200
    assert (await h.client.post(path(member.subject), headers=service())).status_code == 200

    # The access token is still unexpired; FacilityOS refuses it everywhere.
    listed = await h.client.get(ROOT + "/contexts", headers=old_context)
    assert listed.status_code == 401 and listed.json()["detail"] == "account_erased"
    queue = await h.client.get(ROOT + "/queue", headers=old_context)
    assert queue.status_code == 401
    linked = await h.client.get(ROOT + "/me/links", headers=old_context)
    assert linked.status_code == 401

    # An administrator cannot invite the erased account back by its old id
    # (`fos_membership.subject` is invisible to the shared write check).
    with pytest.raises(RuleViolation, match="invitee_unavailable"):
        await h.command(
            "administrator",
            "member.invite",
            {
                "subject": member.subject,
                "display_name": "Returning nurse",
                "role": "nurse",
                "service": "outpatient",
                "expires_at": now() + timedelta(days=2),
            },
        )
    assert await count(h, MembershipRow, MembershipRow.subject == member.subject) == 0


async def test_only_user_service_may_purge(harness):
    h = harness
    member = h.members["registrar"]
    user = issue_access_token(subject=member.subject, role="admin", secret=SECRET)
    assert (await h.client.post(path(member.subject))).status_code == 401
    assert (
        await h.client.post(path(member.subject), headers={"Authorization": "Bearer " + user})
    ).status_code == 403
    assert (
        await h.client.post(path(member.subject), headers=service("hms_service"))
    ).status_code == 403
    assert await count(h, MembershipRow, MembershipRow.subject == member.subject) == 1


async def test_an_unreachable_clinical_store_is_503_without_receipt(harness):
    from contextlib import asynccontextmanager

    h = harness
    services = h.client._transport.app.state.services
    original = services.tenants

    class Broken:
        @asynccontextmanager
        async def lease(self, authority_id):
            raise RuleViolation("required_authority_unavailable", 503)
            yield  # pragma: no cover

    services.tenants = Broken()
    try:
        member = h.members["registrar"]
        response = await h.client.post(path(member.subject), headers=service())
    finally:
        services.tenants = original
    assert response.status_code == 503 and "receipt" not in response.json()
    assert response.json()["code"] == "PURGE_INCOMPLETE"
    # The retry finishes the clinical store.
    retry = await h.client.post(path(member.subject), headers=service())
    assert retry.status_code == 200 and retry.json()["deleted"]["memberships_deidentified"] == 1
