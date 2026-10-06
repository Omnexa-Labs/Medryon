from app.domain.records import Patient

from .commands import Commands, Context
from .frontdoor import register_identity


async def register_patient(context: Context) -> Patient:
    payload = dict(context.command.payload)
    identity = {
        name: payload.pop(name, default)
        for name, default in (
            ("identifiers", []),
            ("acknowledged_candidates", []),
            ("duplicate_review_reason", ""),
        )
    }
    patient = Patient(facility_id=context.actor.facility_id, **payload)
    await register_identity(context, patient, **identity)
    return patient


def install(commands: Commands) -> None:
    commands.register("patient.register", register_patient)
