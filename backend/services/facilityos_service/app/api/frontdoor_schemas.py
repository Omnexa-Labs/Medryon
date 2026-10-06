from typing import Annotated, Literal

from pydantic import Field, model_validator

from .schemas import BirthDate, Identifier, Identifiers, Input, ShortText

Reason = Annotated[str, Field(min_length=1, max_length=2000)]
Optional = Annotated[str, Field(max_length=2000)]


class SearchInput(Input):
    query: Annotated[str, Field(min_length=2, max_length=160)]
    after: Identifier | None = None
    limit: Annotated[int, Field(ge=1, le=100)] = 30


class MatchInput(BirthDate):
    display_name: ShortText
    identifiers: Identifiers = Field(default_factory=list)


class CorrectInput(BirthDate):
    display_name: ShortText
    sex: Literal["female", "male", "other", "unknown"]
    identity_certainty: Literal["patient_reported", "document_verified", "unknown"]
    reason: Reason


class RetireInput(Input):
    reason: Reason


class ResolveInput(Input):
    decision: Literal["distinct", "duplicate", "open"]
    surviving_id: Identifier | None = None
    reason: Reason

    @model_validator(mode="after")
    def surviving_record(self):
        if (self.decision == "duplicate") != bool(self.surviving_id):
            raise ValueError("Only a duplicate decision names the surviving record")
        return self


class CloseInput(Input):
    outcome: Literal["left_unseen", "cancelled"]
    reason: Reason


class TriageInput(Input):
    chief_complaint: Reason
    duration: ShortText
    acuity: Literal["emergency", "very_urgent", "urgent", "routine"]
    acuity_reason: Optional = ""
    consciousness: Literal["alert", "voice", "pain", "unresponsive"]
    pain_score: Annotated[int, Field(ge=0, le=10)] | None = None
    red_flags: Optional = ""
    population_note: Optional = ""
