"""Account erasure: cut one deleted MedApp account out of a clinical authority.

`POST /internal/accounts/{user_id}/purge` (user_service only; `app/api/erasure_routes.py`)
fences the account in the control store and deletes its context grants, facility
contexts and link attempts there (`app/infrastructure/security/erasure.py`), then runs
`erase_account` once per configured clinical authority, each in its own transaction.

FacilityOS is a facility's clinical record: what a member did is evidence other
members, patients and auditors need, and the clinical evidence tables are immutable
by design (PostgreSQL triggers reject UPDATE/DELETE). So the rule is: the account's
OWN rows go, shared rows stay with the account's identifiers replaced by a neutral
marker, and immutable evidence is kept as it is (reported in the receipt).

Control store (`erasure.py` in infrastructure/security):

| table                 | key                  | decision |
|-----------------------|----------------------|----------|
| erasure_fences        | subject_id = account | WRITTEN first, same transaction; kept (account id only) |
| fos_context_grant     | subject = account    | delete (a rebuildable projection of memberships) |
| fos_facility_context  | subject = account    | delete (its opaque handles stop resolving) |
| fos_link_attempt      | subject = account    | delete (the account's own rate-limit counter) |

Each clinical store (this module):

| table              | key                                   | decision |
|--------------------|---------------------------------------|----------|
| erasure_fences     | subject_id = account                  | WRITTEN first, same transaction; kept (account id only) |
| fos_membership     | subject = account                     | kept, DE-IDENTIFIED: subject -> `erased:<membership id>` (unique, not derivable from the account), display_name -> "Deleted user", practitioner_id / credential_reference / credential_version -> NULL, no privileges, inactive and off duty, status `terminated` (`declined` / `terminated` stay), status_reason `account_erased`. Its id stays: assignments, tasks, orders, reviews, notes and audit entries of other members' work point at it. Open work first gets a coverage case, as on any termination |
| fos_notification   | recipient = one of those memberships  | delete (the member's own inbox) |
| fos_patient_link   | medapp_subject = account              | link ENDED (`ended_by` `account_erasure`), medapp_subject -> NULL; the chart is the facility's record |
| fos_audit, fos_receipt, fos_outbox | new rows                  | one `membership.erase` / `link.erase` effect per row changed, acted by the neutral `medapp:account-erasure` actor (never the account id) |
| fos_audit, fos_receipt | actor = account (past rows)       | KEPT unchanged: immutable clinical evidence (UPDATE/DELETE rejected by trigger); receipts' stored responses may also hold the membership's subject and display name as they were |
| fos_credential_review | eligibility_snapshot.subject = account | KEPT unchanged: immutable credential evidence |
| signed notes, observations, triage, results, prescriptions, ... | membership ids | KEPT: they name the (now de-identified) membership, not the account |

The account's identifiers in the immutable rows above are the receipt's `retained`
categories; removing them needs a deliberate clinical-records decision and a
migration that relaxes the immutability triggers, not this purge.

Idempotent: a repeat finds no membership or link of the account and changes nothing.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

from app.domain.errors import require
from app.domain.policies import Actor
from app.domain.records import Membership, now

from .commands import digest
from .ports import UnitOfWork

logger = logging.getLogger(__name__)

ERASED_SUBJECT_PREFIX = "erased:"
ERASURE_ACTOR = "medapp:account-erasure"
ERASURE_MEMBERSHIP = "account_erasure"
DELETED_NAME = "Deleted user"
FINAL_STATUSES = frozenset({"declined", "terminated"})

#: What erasure deliberately keeps about the account (the receipt's `retained`):
#: one entry per kept identifier, with every place it stays (`table.column`, or
#: `table.column.key` inside JSON) and the form it is stored in.
RETAINED = [
    {
        "category": "erasure_fence",
        "reason": "account id only, in the control store and every clinical store; blocks recreation",
    },
    {
        "category": "deidentified_membership",
        "columns": "fos_membership.id, fos_membership.subject",
        "form": "membership id (a FacilityOS-local id, never the account id); subject "
        "is the per-membership marker 'erased:<membership id>'",
        "reason": "membership rows keep their id and role for other members' clinical "
        "evidence; subject, name and credential references replaced",
    },
    {
        "category": "immutable_clinical_audit",
        "columns": "fos_audit.actor, fos_receipt.actor, fos_receipt.response.resource."
        "subject, fos_receipt.response.resource.display_name, fos_receipt.response."
        "resource.practitioner_id, fos_receipt.response.resource.credential_reference, "
        "fos_receipt.response.resource.medapp_subject, "
        "fos_receipt.response.resource.eligibility_snapshot, "
        "fos_credential_review.eligibility_snapshot.subject, "
        "fos_credential_review.eligibility_snapshot.practitioner_id, "
        "fos_credential_review.eligibility_snapshot.reference",
        "form": "raw account id as recorded; in fos_receipt.response also the "
        "membership's display name and credential references as they were",
        "reason": "audit entries, operation receipts and credential reviews keep the "
        "acting account id as recorded: immutable clinical evidence (PostgreSQL "
        "triggers reject UPDATE/DELETE); removing it is an open records decision",
    },
]


def erased_subject(membership_id: str) -> str:
    """The neutral marker that replaces the account on one membership."""
    return f"{ERASED_SUBJECT_PREFIX}{membership_id}"


@dataclass
class _Coverage:
    """The slice of a command context `administration.retain_coverage` uses."""

    uow: UnitOfWork


async def _effect(uow: UnitOfWork, authority_id: str, action: str, record, at: datetime) -> None:
    epoch = await uow.authority_epoch(authority_id)
    if epoch is None:  # an inactive authority: the rows are still erased, unannounced
        return
    actor = Actor(ERASURE_ACTOR, ERASURE_MEMBERSHIP, record.facility_id, authority_id, epoch)
    await uow.commit_effect(
        actor,
        action,
        f"{action}:{record.id}:{record.version}",
        digest({"resource": record.id, "version": record.version}),
        record,
        at,
    )


async def _erase_membership(uow: UnitOfWork, authority_id: str, member: Membership, at) -> None:
    from .administration import retain_coverage

    await uow.lock_facility(member.facility_id, exclusive=True)
    if member.active or member.on_duty:
        # As on any termination: open work goes to a coverage case before access stops.
        await retain_coverage(_Coverage(uow), member, "account_erased")
    if member.status not in FINAL_STATUSES:
        member.status = "terminated"
    member.subject = erased_subject(member.id)
    member.display_name = DELETED_NAME
    member.practitioner_id = member.credential_reference = member.credential_version = None
    member.privileges, member.credential_actions = [], []
    member.active = member.on_duty = False
    member.duty_until = member.eligible_until = None
    member.status_reason = "account_erased"
    member.version += 1
    await uow.records.save(member)
    await _effect(uow, authority_id, "membership.erase", member, at)


async def erase_account(
    uow: UnitOfWork, authority_id: str, subject: str, request_id: str | None
) -> dict[str, int]:
    """Erase `subject` from this clinical store (see the module table). The caller
    opened `uow` on the authority's store and commits it."""
    require(not subject.startswith(ERASED_SUBJECT_PREFIX), "invalid_subject", 422)
    await uow.fence_subject(subject, request_id)
    at = now()
    counts = {"memberships_deidentified": 0, "notifications": 0, "patient_links_ended": 0}
    for member in await uow.records.find("membership", subject=subject):
        counts["notifications"] += await uow.records.delete(
            "notification", recipient_id=member.id, facility_id=member.facility_id
        )
        await _erase_membership(uow, authority_id, member, at)
        counts["memberships_deidentified"] += 1
    for link in await uow.records.find("patient_link", medapp_subject=subject):
        await uow.lock_facility(link.facility_id)
        await uow.lock_patient(link.patient_id, link.facility_id)
        if link.status != "ended":
            link.status, link.ended_at, link.ended_by = "ended", at, ERASURE_MEMBERSHIP
            link.ended_reason = "MedApp account deleted"
        link.medapp_subject = None
        link.version += 1
        await uow.records.save(link)
        await _effect(uow, authority_id, "link.erase", link, at)
        counts["patient_links_ended"] += 1
    return counts


class ControlErasure(Protocol):
    """The control store's part (fence, grants, contexts, link attempts)."""

    async def erase(self, subject: str, request_id: str | None) -> dict[str, int]: ...


class ErasureIncomplete(Exception):
    """A clinical store could not be erased; the purge is not complete (retry)."""


@dataclass
class AccountErasure:
    control: ControlErasure
    # A unit of work on one authority's clinical store, committed on clean exit.
    store: Callable[[str], AbstractAsyncContextManager[UnitOfWork]]
    authorities: list[str]

    async def run(self, subject: str, request_id: str | None) -> dict[str, int]:
        """Control store first (committed: no new context for the account from here),
        then each clinical store in its own transaction. Raises `ErasureIncomplete`."""
        counts = await self.control.erase(subject, request_id)
        for authority_id in self.authorities:
            try:
                async with self.store(authority_id) as uow:
                    found = await erase_account(uow, authority_id, subject, request_id)
            except Exception as exc:
                logger.warning("account_erasure.store_failed authority=%s", authority_id)
                raise ErasureIncomplete(authority_id) from exc
            for key, value in found.items():
                counts[key] = counts.get(key, 0) + value
        return counts


__all__ = [
    "DELETED_NAME",
    "ERASED_SUBJECT_PREFIX",
    "ERASURE_ACTOR",
    "RETAINED",
    "AccountErasure",
    "ControlErasure",
    "ErasureIncomplete",
    "erase_account",
    "erased_subject",
]
