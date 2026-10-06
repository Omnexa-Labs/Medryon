from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter
from pydantic import Field, field_validator, model_validator

from .routes import Current, Key, Match, run
from .schemas import Identifier, Input, ShortText

router = APIRouter(prefix="/v1/facilityos")
Text = Annotated[str, Field(max_length=2000)]


class ItemInput(Input):
    medication: ShortText
    form: ShortText
    strength: ShortText
    dose: ShortText
    route: ShortText
    frequency: ShortText
    duration: ShortText
    quantity: Annotated[str, Field(min_length=1, max_length=32)]
    indication: ShortText
    instructions: Text = ""
    code_system: ShortText | None = None
    code: ShortText | None = None
    code_version: ShortText | None = None

    @model_validator(mode="after")
    def coding(self):
        codes = [self.code_system, self.code, self.code_version]
        if any(codes) and not all(codes):
            raise ValueError("Coding requires system, code and version")
        return self


class Content(Input):
    items: Annotated[list[ItemInput], Field(min_length=1, max_length=20)]
    valid_until: str
    repeats_allowed: Annotated[int, Field(ge=0, le=11)] = 0
    note: Text = ""

    @field_validator("valid_until")
    @classmethod
    def iso_date(cls, value):
        return date.fromisoformat(value).isoformat()


class PrescriptionInput(Content):
    encounter_id: Identifier | None = None
    replaces_id: Identifier | None = None


class IssueInput(Input):
    challenge: Identifier
    professional_confirmation: Literal[True]
    # The prescriber saw the recorded allergies, medicines and the checks that do not exist.
    safety_acknowledged: Literal[True]
    override_reason: Text = ""


class ReasonInput(Input):
    reason: Annotated[str, Field(min_length=1, max_length=2000)]


@router.post("/visits/{id}/prescriptions", status_code=201)
async def draft(id: UUID, body: PrescriptionInput, current: Current, key: Key, match: Match = None):
    return await run(current, "prescription.draft", key, body, id, match)


@router.patch("/prescriptions/{id}")
async def update(id: UUID, body: Content, current: Current, key: Key, match: Match = None):
    return await run(current, "prescription.update", key, body, id, match)


@router.post("/prescriptions/{id}/issue-intents", status_code=201)
async def freeze(id: UUID, current: Current, key: Key, match: Match = None):
    return await run(current, "prescription.freeze", key, id=id, match=match)


@router.post("/prescription-intents/{id}/issue", status_code=201)
async def issue(id: UUID, body: IssueInput, current: Current, key: Key, match: Match = None):
    return await run(current, "prescription.issue", key, body, id, match)


@router.post("/prescriptions/{id}/cancel")
async def cancel(id: UUID, body: ReasonInput, current: Current, key: Key, match: Match = None):
    return await run(current, "prescription.cancel", key, body, id, match)
