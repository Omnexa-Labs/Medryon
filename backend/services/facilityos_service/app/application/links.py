"""Controlled link between a local record and a MedAPP account. Nothing is imported or disclosed."""

import hashlib
import secrets
from datetime import timedelta

from app.domain.errors import require
from app.domain.frontdoor import PatientLink
from app.domain.policies import Actor
from app.domain.records import now

from .commands import Commands, Context, digest

# Unambiguous characters; about 49 bits, single use, short lived.
ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
CODE_LENGTH = 10
CODE_MINUTES = 15


def code_hash(code: str) -> str:
    normalized = "".join(c for c in code.upper() if c.isalnum())
    return hashlib.sha256(normalized.encode()).hexdigest()


async def request_link(c: Context) -> PatientLink:
    """Staff start a link. The account is named later, by its holder entering the code."""
    patient = await c.load("patient", c.command.target_id)
    require(patient.record_status == "active", "patient_record_duplicate", 409)
    for link in await c.uow.records.find("patient_link", patient_id=patient.id):
        if link.status == "pending" and link.expires_at <= c.at:
            link.status, link.ended_at, link.ended_by = "ended", c.at, c.member.id
            link.ended_reason = "Code expired"
            await c.change(link)
        else:
            require(link.status == "ended", "patient_link_exists", 409)
    code = "".join(secrets.choice(ALPHABET) for _ in range(CODE_LENGTH))
    link = PatientLink(
        facility_id=patient.facility_id,
        patient_id=patient.id,
        code_hash=code_hash(code),
        expires_at=c.at + timedelta(minutes=CODE_MINUTES),
        requested_by=c.member.id,
        requested_at=c.at,
    )
    await c.uow.records.save(link, new=True)
    # Shown to the registrar once; a lost response needs a new request, not a replay.
    c.once["link_code"] = code
    return link


async def end_link(c: Context) -> PatientLink:
    link = await c.load("patient_link", c.command.target_id)
    require(link.status != "ended", "patient_link_ended", 409)
    link.status, link.ended_at, link.ended_by = "ended", c.at, c.member.id
    link.ended_reason = c.command.payload["reason"]
    await c.change(link)
    return link


def install(commands: Commands) -> None:
    commands.register("link.request", request_link, "patient")
    commands.register("link.end", end_link, "patient_link")


class PatientLinks:
    """Used by the account holder, who has no facility membership or chart access."""

    def __init__(self, uow_factory):
        self.uow_factory = uow_factory

    async def _actor(self, uow, authority_id, facility_id, subject):
        epoch = await uow.authority_epoch(authority_id)
        require(epoch is not None, "resource_unavailable", 404)
        return Actor(subject, "patient", facility_id, authority_id, epoch, "patient_link")

    async def _commit(self, uow, actor, action, link, at):
        await uow.commit_effect(
            actor, action, link.id, digest({"link": link.id, "version": link.version}), link, at
        )

    async def confirm(self, authority_id: str, subject: str, code: str) -> dict | None:
        """Bind the caller's own account to the record whose code they were given."""
        async with self.uow_factory() as uow:
            found = await uow.records.find("patient_link", code_hash=code_hash(code))
            if not found:
                return None
            actor = await self._actor(uow, authority_id, found[0].facility_id, subject)
            await uow.lock_facility(actor.facility_id)
            await uow.lock_patient(found[0].patient_id, actor.facility_id)
            link, at = await uow.records.get("patient_link", found[0].id), now()
            require(link.status == "pending" and link.expires_at > at, "link_code_unavailable", 409)
            # One account maps to one record here; a second match means duplicate records.
            require(
                not await uow.records.find(
                    "patient_link",
                    facility_id=link.facility_id,
                    medapp_subject=subject,
                    status="active",
                ),
                "account_already_linked",
                409,
            )
            link.status, link.medapp_subject, link.confirmed_at = "active", subject, at
            link.version += 1
            await uow.records.save(link)
            await self._commit(uow, actor, "link.confirm", link, at)
            return await self._view(uow, link)

    async def mine(self, subject: str) -> list[dict]:
        async with self.uow_factory() as uow:
            links = await uow.records.find("patient_link", medapp_subject=subject, status="active")
            return [await self._view(uow, link) for link in links]

    async def revoke(self, authority_id: str, subject: str, link_id: str) -> bool:
        async with self.uow_factory() as uow:
            found = await uow.records.find(
                "patient_link", id=link_id, medapp_subject=subject, status="active"
            )
            if not found:
                return False
            actor = await self._actor(uow, authority_id, found[0].facility_id, subject)
            await uow.lock_facility(actor.facility_id)
            await uow.lock_patient(found[0].patient_id, actor.facility_id)
            link, at = await uow.records.get("patient_link", link_id), now()
            if link.status != "active":
                return False
            link.status, link.ended_at, link.ended_by = "ended", at, "account_holder"
            link.ended_reason = "Ended by the account holder"
            link.version += 1
            await uow.records.save(link)
            await self._commit(uow, actor, "link.revoke", link, at)
            return True

    async def _view(self, uow, link) -> dict:
        facility = await uow.records.get("facility", link.facility_id)
        # The holder learns which facility is linked, not any record content.
        return {
            "id": link.id,
            "facility_name": facility.display_name,
            "status": link.status,
            "confirmed_at": link.confirmed_at,
        }
