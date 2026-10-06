from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator, model_validator

Identifier = Annotated[str, Field(pattern=r"^[0-9a-fA-F-]{36}$", min_length=36, max_length=36)]
ShortText = Annotated[str, Field(min_length=1, max_length=160)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class BirthDate(Input):
    date_of_birth: str | None = None

    @field_validator("date_of_birth")
    @classmethod
    def valid_birth_date(cls, value):
        if value is None:
            return value
        born = date.fromisoformat(value)
        if born > date.today():
            raise ValueError("date_of_birth must not be in the future")
        # One stored form, so equal dates always compare equal during matching.
        return born.isoformat()


class IdentifierInput(Input):
    system: Literal["national_id", "health_insurance", "external_mrn", "phone"]
    value: Annotated[str, Field(min_length=1, max_length=64)]


Identifiers = Annotated[list[IdentifierInput], Field(max_length=8)]


class PatientInput(BirthDate):
    mrn: Annotated[str, Field(min_length=1, max_length=64)]
    display_name: ShortText
    identity_certainty: Literal["patient_reported", "document_verified", "unknown"] = (
        "patient_reported"
    )
    sex: Literal["female", "male", "other", "unknown"] = "unknown"
    identifiers: Identifiers = []
    # Every candidate returned by the match preview must be named here to proceed.
    acknowledged_candidates: Annotated[list[Identifier], Field(max_length=20)] = []
    duplicate_review_reason: Annotated[str, Field(max_length=2000)] = ""


class VisitInput(Input):
    patient_id: Identifier
    service: ShortText
    reason: Annotated[str, Field(min_length=1, max_length=2000)]
    arrival_mode: Literal["walk_in", "scheduled", "referral", "emergency"] = "walk_in"
    # Stated by registration to place a routine arrival in a service that is full.
    capacity_override: Annotated[str, Field(max_length=2000)] = ""


class ReceiverInput(Input):
    receiver_id: Identifier


class ObservationInput(Input):
    concept: Literal[
        "heart_rate",
        "respiratory_rate",
        "temperature",
        "weight",
        "height",
        "blood_pressure_systolic",
        "blood_pressure_diastolic",
        "spo2",
    ]
    value: Annotated[str, Field(min_length=1, max_length=32)]
    unit: Annotated[str, Field(min_length=1, max_length=16)]
    effective_at: AwareDatetime
    amends_id: Identifier | None = None

    @model_validator(mode="after")
    def value_and_unit(self):
        units = {
            "heart_rate": "/min",
            "respiratory_rate": "/min",
            "temperature": "Cel",
            "weight": "kg",
            "height": "cm",
            "blood_pressure_systolic": "mm[Hg]",
            "blood_pressure_diastolic": "mm[Hg]",
            "spo2": "%",
        }
        if self.unit != units[self.concept]:
            raise ValueError("Unit does not match the observation concept")
        try:
            if not Decimal(self.value).is_finite():
                raise ValueError("Observation value must be finite")
        except InvalidOperation as exc:
            raise ValueError("Observation value must be numeric") from exc
        return self


class NoteInput(Input):
    content: Annotated[str, Field(min_length=1, max_length=32000)]
    amends_id: Identifier | None = None


class EditNoteInput(Input):
    content: Annotated[str, Field(min_length=1, max_length=32000)]


class SignInput(Input):
    challenge: Identifier
    professional_confirmation: Literal[True]


class TaskInput(Input):
    title: Annotated[str, Field(min_length=1, max_length=2000)]
    due_at: AwareDatetime
    required: bool = True


class EvidenceInput(Input):
    evidence: Annotated[str, Field(min_length=1, max_length=4000)]


class HandoffInput(ReceiverInput):
    summary: Annotated[str, Field(min_length=1, max_length=4000)]


class DispositionInput(Input):
    disposition: Annotated[str, Field(min_length=1, max_length=2000)]


class ContextInput(Input):
    grant_id: Identifier
