"""Operator bootstrap: first facility and administrator; no token or credential minting."""

import argparse
import asyncio
from uuid import UUID

from app.api.administration_schemas import FacilityInput
from app.application.bootstrap import initial_configuration
from app.application.commands import digest
from app.composition import Services
from app.config import Settings
from app.domain.policies import Actor
from app.domain.records import Membership, now
from app.infrastructure.persistence.models import Authority
from app.infrastructure.persistence.uow import SqlUnitOfWork


async def bootstrap(args):
    config = FacilityInput(
        display_name=args.name,
        organization_name=args.organization,
        country=args.country,
        timezone=args.timezone,
        registration_reference=args.registration_reference,
    )
    settings = Settings()
    if args.authority not in settings.tenant_databases:
        raise RuntimeError("Authority must be provisioned in the operator tenant map")
    services = Services(settings)
    try:
        async with (
            services.tenants.lease(args.authority) as sessions,
            SqlUnitOfWork(sessions) as uow,
        ):
            authority = await uow.session.get(Authority, args.authority, with_for_update=True)
            if authority is None:
                authority = Authority(id=args.authority, epoch=1, active=True)
                uow.session.add(authority)
                await uow.session.flush()
            if not authority.active:
                raise RuntimeError("Authority is inactive")
            existing = await uow.records.find("facility", id=args.facility)
            if existing:
                members = await uow.records.find(
                    "membership",
                    facility_id=args.facility,
                    subject=args.admin_subject,
                    role="administrator",
                    active=True,
                )
                if not members:
                    raise RuntimeError("Existing facility requires its administration workflow")
                print("Facility and initial administrator already exist; no access was changed.")
                return
            facility = await initial_configuration(
                uow.records, args.facility, **config.model_dump()
            )
            member = Membership(
                facility_id=args.facility,
                subject=args.admin_subject,
                display_name=args.admin_name,
                role="administrator",
                service="outpatient",
                on_duty=False,
                credential_status="not_applicable",
            )
            await uow.records.save(member, new=True)
            actor = Actor(
                "operator:" + args.operator,
                member.id,
                args.facility,
                args.authority,
                authority.epoch,
            )
            await uow.commit_effect(
                actor,
                "facility.bootstrap",
                args.facility,
                digest(config.model_dump()),
                facility,
                now(),
            )
            print("Facility created. The nominated account can sign in and invite staff.")
    finally:
        await services.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in (
        "authority",
        "facility",
        "admin-subject",
        "admin-name",
        "name",
        "organization",
        "country",
        "timezone",
        "registration-reference",
        "operator",
    ):
        parser.add_argument("--" + name, required=True)
    args = parser.parse_args()
    args.facility = str(UUID(args.facility))
    args.admin_subject = str(UUID(args.admin_subject))
    asyncio.run(bootstrap(args))


if __name__ == "__main__":
    main()
