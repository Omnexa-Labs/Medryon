from typing import Annotated, Literal

from pydantic import AwareDatetime, Field, model_validator

from .schemas import Identifier, Input, ShortText

Section = Literal["allergy", "medication", "history", "condition"]
Source = Literal["patient", "caregiver", "document", "clinician"]
Detail = Annotated[str, Field(min_length=1, max_length=2000)]


class FactInput(Input):
    label: ShortText
    certainty: Literal["unconfirmed", "confirmed", "refuted"] = "unconfirmed"
    source: Source
    source_detail: Detail
    effective_at: AwareDatetime
    amends_id: Identifier | None = None
    correction_reason: Annotated[str, Field(max_length=2000)] = ""
    code_system: ShortText | None = None
    code: ShortText | None = None
    code_version: ShortText | None = None

    @model_validator(mode="after")
    def correction_and_coding(self):
        if bool(self.amends_id) != bool(self.correction_reason):
            raise ValueError("A correction requires its predecessor and a reason")
        if self.status == "entered_in_error" and not self.amends_id:
            raise ValueError("Entered in error requires an existing fact")
        codes = [self.code_system, self.code, self.code_version]
        if any(codes) and not all(codes):
            raise ValueError("Coding requires system, code and version")
        return self


class AllergyInput(FactInput):
    status: Literal["active", "inactive", "resolved", "entered_in_error"] = "active"
    reaction: Detail
    severity: Literal["unknown", "mild", "moderate", "severe"] = "unknown"


class MedicationInput(FactInput):
    status: Literal["taking", "not_taking", "stopped", "unknown", "entered_in_error"] = "unknown"
    dose: ShortText
    route: ShortText
    frequency: ShortText


class HistoryInput(FactInput):
    status: Literal["active", "resolved", "entered_in_error"] = "active"
    category: Literal["medical", "surgical", "family", "social"]
    detail: Detail


class ConditionInput(FactInput):
    status: Literal["active", "inactive", "resolved", "entered_in_error"] = "active"
    classification: Literal["problem", "encounter_diagnosis"]
    encounter_id: Identifier | None = None

    @model_validator(mode="after")
    def diagnosis_encounter(self):
        if (self.classification == "encounter_diagnosis") != bool(self.encounter_id):
            raise ValueError("Only an encounter diagnosis requires an encounter")
        return self


class ReviewInput(Input):
    section: Section
    decision: Literal["reviewed", "none_reported", "unable_to_review"]
    facts_hash: Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
    source: Source
    source_detail: Detail
