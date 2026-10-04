from app.domain.records import Patient

from .commands import Commands, Context


async def register_patient(context: Context) -> Patient:
    patient = Patient(facility_id=context.actor.facility_id, **context.command.payload)
    await context.uow.records.save(patient, new=True)
    return patient


def install(commands: Commands) -> None:
    commands.register("patient.register", register_patient)
