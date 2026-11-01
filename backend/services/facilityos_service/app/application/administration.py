"""Governed local configuration, workforce and service coverage workflows."""

from app.domain.administration import CoverageCase, CredentialReview, Service, Unit
from app.domain.errors import require
from app.domain.policies import CLINICAL_ROLES, ROLE_ACTIONS, authorize, eligible, is_eligible
from app.domain.records import Membership, now

from .commands import Commands, public
from .queries import Queries


async def enabled_service(records, facility_id, code):
    services = await records.find("service", facility_id=facility_id, code=code, active=True)
    require(bool(services), "service_unavailable", 409)
    unit = await records.get("unit", services[0].unit_id)
    require(unit.active and unit.facility_id == facility_id, "service_unavailable", 409)
    return services[0]


async def configure(c):
    facility = await c.load("facility", c.command.target_id)
    for field, value in c.command.payload.items():
        setattr(facility, field, value)
    await c.change(facility)
    return facility


async def unit_create(c):
    unit = Unit(facility_id=c.actor.facility_id, **c.command.payload)
    await c.uow.records.save(unit, new=True)
    return unit


async def unit_update(c):
    unit = await c.load("unit", c.command.target_id)
    if not c.command.payload["active"]:
        services = await c.uow.records.find(
            "service", facility_id=c.actor.facility_id, unit_id=unit.id, active=True
        )
        require(not services, "unit_has_active_services", 409)
    unit.display_name = c.command.payload["display_name"]
    unit.active = c.command.payload["active"]
    await c.change(unit)
    return unit


async def require_lead(c, code):
    """A service lead is a clinician of that same service."""
    if lead_id := c.command.payload.get("escalation_lead_id"):
        lead = await c.load("membership", lead_id)
        require(
            lead.active and lead.role == "clinician" and lead.service == code,
            "escalation_lead_ineligible",
            422,
        )


async def service_create(c):
    unit = await c.load("unit", c.command.payload["unit_id"])
    require(unit.active, "unit_inactive", 409)
    await require_lead(c, c.command.payload["code"])
    service = Service(facility_id=c.actor.facility_id, **c.command.payload)
    await c.uow.records.save(service, new=True)
    return service


async def service_update(c):
    service = await c.load("service", c.command.target_id)
    await require_lead(c, service.code)
    unit = await c.load("unit", c.command.payload["unit_id"])
    require(unit.active or not c.command.payload["active"], "unit_inactive", 409)
    if not c.command.payload["active"]:
        for kind in ("visit", "task"):
            work = await c.uow.records.find(
                kind, facility_id=c.actor.facility_id, service=service.code
            )
            require(
                not any(w.status in {"registered", "active", "requested"} for w in work),
                "service_has_open_work",
                409,
            )
        members = await c.uow.records.find(
            "membership",
            facility_id=c.actor.facility_id,
            service=service.code,
            active=True,
            on_duty=True,
        )
        require(not members, "service_has_duty_holders", 409)
    for field, value in c.command.payload.items():
        setattr(service, field, value)
    await c.change(service)
    return service


async def invite(c):
    p = c.command.payload
    require(p["subject"] != c.member.subject, "self_administration_disallowed", 403)
    # `fos_membership.subject` is invisible to the shared erasure write check: an
    # account this authority was purged of cannot be invited back by its old id.
    require(not await c.uow.is_erased(p["subject"]), "invitee_unavailable", 409)
    require(
        c.at < p["expires_at"] and (p["expires_at"] - c.at).days < 15,
        "invalid_invitation_expiry",
        422,
    )
    await enabled_service(c.uow.records, c.actor.facility_id, p["service"])
    member = Membership(
        facility_id=c.actor.facility_id,
        subject=p["subject"],
        display_name=p["display_name"],
        role=p["role"],
        service=p["service"],
        active=False,
        on_duty=False,
        status="invited",
        invited_by=c.member.id,
        invitation_expires_at=p["expires_at"],
        credential_status="unreviewed",
    )
    await c.uow.records.save(member, new=True)
    return member


async def respond(c):
    member = await c.load("membership", c.command.target_id)
    require(
        member.subject == c.actor.subject and member.id == c.actor.membership_id,
        "resource_unavailable",
        404,
    )
    require(
        member.status == "invited" and member.invitation_expires_at > c.at,
        "invitation_unavailable",
        409,
    )
    member.status = "active" if c.command.payload["accept"] else "declined"
    member.active = c.command.payload["accept"]
    member.accepted_at = c.at
    await c.change(member)
    return member


async def target_member(c):
    member = await c.load("membership", c.command.target_id)
    require(member.subject != c.member.subject, "self_administration_disallowed", 403)
    return member


async def retain_coverage(c, member, reason):
    """Called under the exclusive facility lock; access can stop before coverage accepts."""
    scopes = await c.uow.records.find(
        "scope", facility_id=member.facility_id, holder_id=member.id, ended_at=None
    )
    tasks = await c.uow.records.find("task", facility_id=member.facility_id, owner_id=member.id)
    pending = await c.uow.records.find(
        "coverage_case",
        facility_id=member.facility_id,
        membership_id=member.id,
        status="awaiting_acceptance",
    )
    from .orders import open_work

    orders, reviews = await open_work(c.uow.records, member.facility_id, member.id)
    if not pending and (scopes or orders or reviews or any(t.status != "completed" for t in tasks)):
        await c.uow.records.save(
            CoverageCase(
                facility_id=member.facility_id,
                membership_id=member.id,
                service=member.service,
                reason="Staff unavailable; coverage required",
            ),
            new=True,
        )


async def status(c):
    member = await target_member(c)
    target = c.command.payload["status"]
    allowed = {
        "invited": {"terminated"},
        "active": {"leave", "suspended", "terminated"},
        "leave": {"active", "suspended", "terminated"},
        "suspended": {"active", "terminated"},
    }
    require(target in allowed.get(member.status, set()), "invalid_membership_transition", 409)
    if member.role == "administrator" and member.active:
        admins = await c.uow.records.find(
            "membership", facility_id=member.facility_id, role="administrator", active=True
        )
        require(len(admins) > 1, "last_administrator_required", 409)
    member.status, member.status_reason = target, c.command.payload["reason"]
    member.active, member.on_duty, member.duty_until = target == "active", False, None
    await retain_coverage(c, member, member.status_reason)
    await c.change(member)
    return member


async def privileges(c):
    member = await target_member(c)
    require(member.active and member.role in CLINICAL_ROLES, "clinical_membership_required", 409)
    actions = set(c.command.payload["privileges"])
    require(actions <= ROLE_ACTIONS[member.role], "privilege_outside_role", 422)
    if actions:
        require(
            member.credential_status == "approved" and member.eligible_until > c.at,
            "reviewed_credential_required",
            409,
        )
        require(actions <= set(member.credential_actions), "privilege_outside_credential", 403)
    if set(member.privileges) - actions:
        member.on_duty, member.duty_until = False, None
        await retain_coverage(c, member, c.command.payload["reason"])
    member.privileges = sorted(actions)
    member.status_reason = c.command.payload["reason"]
    await c.change(member)
    return member


async def duty(c):
    member = await target_member(c)
    require(member.active, "membership_inactive", 409)
    p = c.command.payload
    if p["on_duty"]:
        await enabled_service(c.uow.records, member.facility_id, member.service)
        pending = await c.uow.records.find(
            "coverage_case",
            facility_id=member.facility_id,
            membership_id=member.id,
            status="awaiting_acceptance",
        )
        require(not pending, "coverage_acceptance_required", 409)
        require(p["until"] is not None and c.at < p["until"], "duty_end_required", 422)
        if member.role in CLINICAL_ROLES:
            require(
                member.credential_status == "approved"
                and member.eligible_until is not None
                and p["until"] <= member.eligible_until
                and bool(member.privileges),
                "reviewed_credential_required",
                409,
            )
        member.duty_until = p["until"]
    else:
        member.duty_until = None
        await retain_coverage(c, member, p["reason"])
    member.on_duty = p["on_duty"]
    member.status_reason = p["reason"]
    await c.change(member)
    return member


def review_handler(verifier):
    async def review(c):
        member = await target_member(c)
        require(
            member.active and member.role in CLINICAL_ROLES, "clinical_membership_required", 409
        )
        p = c.command.payload
        evidence = verifier.verify(p["assertion"])
        require(
            (evidence.subject, evidence.facility_id, evidence.role, evidence.service)
            == (member.subject, member.facility_id, member.role, member.service),
            "credential_binding_mismatch",
            403,
        )
        require(evidence.sequence > member.credential_sequence, "credential_version_stale", 409)
        require(evidence.expires_at > c.at, "credential_expired", 403)
        require(
            member.credential_sequence == 0 or member.practitioner_id == evidence.practitioner_id,
            "credential_practitioner_changed",
            403,
        )
        was_eligible = is_eligible(member, c.at)
        previous_duty_end = member.duty_until or member.eligible_until
        previous_privileges = set(member.privileges)
        decision = p["decision"]
        require(decision != "approved" or evidence.status == "active", "credential_not_active", 403)
        review = CredentialReview(
            facility_id=member.facility_id,
            membership_id=member.id,
            reviewer_id=c.member.id,
            evidence_reference=p["evidence_reference"],
            decision=decision,
            reason=p["reason"],
            assertion_hash=evidence.assertion_hash,
            issuer=evidence.issuer,
            sequence=evidence.sequence,
            eligibility_snapshot={
                "subject": evidence.subject,
                "practitioner_id": evidence.practitioner_id,
                "facility_id": evidence.facility_id,
                "role": evidence.role,
                "service": evidence.service,
                "reference": evidence.reference,
                "status": evidence.status,
                "expires_at": evidence.expires_at.isoformat(),
                "actions": sorted(set(evidence.actions)),
                "key_id": evidence.key_id,
            },
        )
        await c.uow.records.save(review, new=True)
        member.credential_status = decision
        member.practitioner_id = evidence.practitioner_id
        member.credential_reference = evidence.reference
        member.credential_sequence = evidence.sequence
        member.credential_version = str(evidence.sequence)
        member.eligible_until = evidence.expires_at if decision == "approved" else None
        member.credential_actions = (
            sorted(set(evidence.actions) & ROLE_ACTIONS[member.role])
            if decision == "approved"
            else []
        )
        member.privileges = sorted(set(member.privileges) & set(member.credential_actions))
        if (
            was_eligible
            and decision == "approved"
            and set(member.privileges) == previous_privileges
        ):
            # Renew evidence without removing accepted work or extending an existing shift.
            member.duty_until = min(previous_duty_end, evidence.expires_at)
        else:
            member.on_duty, member.duty_until = False, None
            await retain_coverage(
                c, member, "Credential review changed eligibility: " + p["reason"]
            )
        await c.change(member)
        return review

    return review


async def accept_coverage(c):
    case = await c.load("coverage_case", c.command.target_id)
    require(case.status == "awaiting_acceptance", "coverage_already_accepted", 409)
    require(
        c.member.role == "clinician"
        and c.member.service == case.service
        and c.member.id != case.membership_id,
        "coverage_receiver_ineligible",
        403,
    )
    eligible(c.member, c.at)
    require(
        {"chart.read", "encounter.start", "note.edit", "note.sign", "task.complete"}
        <= set(c.member.privileges),
        "coverage_receiver_ineligible",
        403,
    )
    await enabled_service(c.uow.records, case.facility_id, case.service)
    scopes = await c.uow.records.find(
        "scope", facility_id=case.facility_id, holder_id=case.membership_id, ended_at=None
    )
    tasks = await c.uow.records.find(
        "task", facility_id=case.facility_id, owner_id=case.membership_id
    )
    tasks = [t for t in tasks if t.status != "completed"]
    for patient_id in sorted({s.patient_id for s in scopes} | {t.patient_id for t in tasks}):
        await c.uow.lock_patient(patient_id, case.facility_id)
    authorize(c.member, c.actor, "coverage.accept", now())
    for scope in scopes:
        scope.holder_id = c.member.id
        await c.change(scope)
        for encounter in await c.uow.records.find(
            "encounter", visit_id=scope.visit_id, author_id=case.membership_id
        ):
            if encounter.status == "in_progress":
                encounter.status = "interrupted"
                await c.change(encounter)
        for draft in await c.uow.records.find(
            "draft", visit_id=scope.visit_id, author_id=case.membership_id, status="draft"
        ):
            draft.status = "retained_after_reassignment"
            await c.change(draft)
        await c.touch_chart(scope.patient_id)
    for task in tasks:
        task.owner_id = c.member.id
        await c.change(task)
    from .orders import open_work, transfer_work

    orders, reviews = await open_work(c.uow.records, case.facility_id, case.membership_id)
    for patient_id in sorted({r.patient_id for r in (*orders, *reviews)}):
        await c.uow.lock_patient(patient_id, case.facility_id)
    await transfer_work(c, case.membership_id, c.member.id)
    case.status, case.accepted_by, case.accepted_at = "accepted", c.member.id, c.at
    await c.change(case)
    return case


class AdministrationQueries(Queries):
    async def configuration(self, actor):
        async with self.uow_factory() as uow:
            member = await self.prepare(uow, actor, "workforce.read")
            return {
                "facility": public(await uow.records.get("facility", actor.facility_id)),
                "units": [
                    public(r) for r in await uow.records.find("unit", facility_id=actor.facility_id)
                ],
                "services": [
                    public(r)
                    for r in await uow.records.find("service", facility_id=actor.facility_id)
                ],
                "role_actions": {k: sorted(v) for k, v in ROLE_ACTIONS.items()},
                "viewer": public(member),
            }

    async def staff(self, actor, *, after=None, limit=30):
        async with self.uow_factory() as uow:
            await self.prepare(uow, actor, "workforce.read")
            rows = await uow.records.page(
                "membership", facility_id=actor.facility_id, after=after, limit=limit + 1
            )
            return {
                "items": [public(r) for r in rows[:limit]],
                "next_cursor": rows[limit - 1].id if len(rows) > limit else None,
            }

    async def detail(self, actor, id, *, after=None, limit=30):
        async with self.uow_factory() as uow:
            await self.prepare(uow, actor, "workforce.read")
            member = await uow.records.get("membership", id)
            require(member.facility_id == actor.facility_id, "resource_unavailable", 404)
            reviews = await uow.records.page(
                "credential_review",
                facility_id=actor.facility_id,
                membership_id=id,
                after=after,
                limit=limit + 1,
            )
            return {
                "member": public(member),
                "reviews": [public(r) for r in reviews[:limit]],
                "reviews_next_cursor": reviews[limit - 1].id if len(reviews) > limit else None,
            }

    async def coverage(self, actor, *, after=None, limit=30):
        async with self.uow_factory() as uow:
            member = await self.prepare(
                uow,
                actor,
                "workforce.read"
                if actor.purpose == "direct_care"
                and (await uow.records.get("membership", actor.membership_id)).role
                in {"administrator", "credential_reviewer"}
                else "coverage.read",
            )
            filters = {"facility_id": actor.facility_id, "status": "awaiting_acceptance"}
            if member.role == "clinician":
                filters["service"] = member.service
            rows = await uow.records.page("coverage_case", after=after, limit=limit + 1, **filters)
            items = []
            for r in rows[:limit]:
                scopes = await uow.records.find(
                    "scope", facility_id=actor.facility_id, holder_id=r.membership_id, ended_at=None
                )
                tasks = await uow.records.find(
                    "task", facility_id=actor.facility_id, owner_id=r.membership_id
                )
                items.append(
                    {
                        **public(r),
                        "reason": "Staff unavailable; coverage required"
                        if member.role == "clinician"
                        else r.reason,
                        "scope_count": len(scopes),
                        "task_count": sum(t.status != "completed" for t in tasks),
                    }
                )
            return {
                "items": items,
                "next_cursor": rows[limit - 1].id if len(rows) > limit else None,
            }


def install(commands: Commands, verifier):
    for action, handler, target in (
        ("facility.configure", configure, "facility"),
        ("unit.create", unit_create, None),
        ("unit.update", unit_update, "unit"),
        ("service.create", service_create, None),
        ("service.update", service_update, "service"),
        ("member.invite", invite, None),
        ("member.respond", respond, "membership"),
        ("member.status", status, "membership"),
        ("member.privileges", privileges, "membership"),
        ("member.duty", duty, "membership"),
        ("member.review", review_handler(verifier), "membership"),
        ("coverage.accept", accept_coverage, "coverage_case"),
    ):
        commands.register(action, handler, target)
