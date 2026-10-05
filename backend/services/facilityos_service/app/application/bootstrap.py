"""Initial local records for an operator-provisioned tenant."""

from app.domain.administration import Facility, Service, Unit


async def initial_configuration(
    repository,
    facility_id,
    *,
    display_name,
    organization_name,
    country,
    timezone,
    registration_reference,
):
    facility = Facility(
        id=facility_id,
        facility_id=facility_id,
        display_name=display_name,
        organization_name=organization_name,
        country=country,
        timezone=timezone,
        registration_reference=registration_reference,
    )
    await repository.save(facility, new=True)
    unit = Unit(facility_id=facility_id, code="general", display_name="General unit")
    await repository.save(unit, new=True)
    service = Service(
        facility_id=facility_id, code="outpatient", display_name="Outpatient", unit_id=unit.id
    )
    await repository.save(service, new=True)
    return facility
