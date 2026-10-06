from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter
from pydantic import AwareDatetime, Field, model_validator

from .routes import Current, Cursor, Key, Limit, Match, run
from .schemas import Identifier, Input, ShortText

router = APIRouter(prefix="/v1/facilityos")
Text = Annotated[str, Field(max_length=2000)]
Reason = Annotated[str, Field(min_length=1, max_length=2000)]


class OrderInput(Input):
    category: Literal["laboratory"] = "laboratory"
    test_name: ShortText
    priority: Literal["routine", "urgent", "stat"] = "routine"
    clinical_note: Text = ""
    specimen_type: ShortText
    performing_service: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_-]{0,63}$")]
    encounter_id: Identifier | None = None
    code_system: ShortText | None = None
    code: ShortText | None = None
    code_version: ShortText | None = None

    @model_validator(mode="after")
    def coding(self):
        codes = [self.code_system, self.code, self.code_version]
        if any(codes) and not all(codes):
            raise ValueError("Coding requires system, code and version")
        return self


class ReasonInput(Input):
    reason: Reason


class CollectInput(Input):
    confirmed_mrn: Annotated[str, Field(min_length=1, max_length=64)]
    confirmed_name: ShortText
    specimen_type: Annotated[str, Field(max_length=160)] = ""
    collected_at: AwareDatetime


class ReceiveInput(Input):
    accession: Annotated[str, Field(min_length=1, max_length=32)]


class ValueInput(Input):
    analyte: ShortText
    value: Annotated[str, Field(min_length=1, max_length=64)]
    unit: Annotated[str, Field(max_length=32)] = ""
    reference_range: Annotated[str, Field(max_length=64)] = ""
    flag: Literal["normal", "abnormal", "critical", "not_assessed"]


Values = Annotated[list[ValueInput], Field(min_length=1, max_length=50)]


class ReportInput(Input):
    values: Values
    comment: Text = ""
    amendment_reason: Text = ""


class ReportUpdate(Input):
    values: Values
    comment: Text


class ResolveInput(Input):
    outcome: Literal["action_taken", "no_action"]
    evidence: Reason


@router.post("/visits/{id}/orders", status_code=201)
async def create_order(id: UUID, body: OrderInput, current: Current, key: Key, match: Match = None):
    return await run(current, "order.create", key, body, id, match)


@router.post("/orders/{id}/cancel")
async def cancel(id: UUID, body: ReasonInput, current: Current, key: Key, match: Match = None):
    return await run(current, "order.cancel", key, body, id, match)


@router.post("/orders/{id}/specimens", status_code=201)
async def collect(id: UUID, body: CollectInput, current: Current, key: Key, match: Match = None):
    return await run(current, "specimen.collect", key, body, id, match)


@router.post("/specimens/{id}/receive")
async def receive(id: UUID, body: ReceiveInput, current: Current, key: Key, match: Match = None):
    return await run(current, "specimen.receive", key, body, id, match)


@router.post("/specimens/{id}/reject")
async def reject(id: UUID, body: ReasonInput, current: Current, key: Key, match: Match = None):
    return await run(current, "specimen.reject", key, body, id, match)


@router.get("/laboratory/worklist")
async def worklist(current: Current, after: Cursor = None, limit: Limit = 30):
    return await current.workspace.laboratory.worklist(current.actor, after=after, limit=limit)


@router.get("/laboratory/reported")
async def reported(current: Current, after: Cursor = None, limit: Limit = 30):
    return await current.workspace.laboratory.worklist(
        current.actor, after=after, limit=limit, reported=True
    )


@router.post("/orders/{id}/reports", status_code=201)
async def report(id: UUID, body: ReportInput, current: Current, key: Key, match: Match = None):
    return await run(current, "result.record", key, body, id, match)


@router.patch("/laboratory/reports/{id}")
async def update_report(
    id: UUID, body: ReportUpdate, current: Current, key: Key, match: Match = None
):
    return await run(current, "result.update", key, body, id, match)


@router.post("/laboratory/reports/{id}/verify", status_code=201)
async def verify(id: UUID, current: Current, key: Key, match: Match = None):
    return await run(current, "result.verify", key, id=id, match=match)


@router.get("/result-reviews")
async def reviews(current: Current, after: UUID | None = None, limit: Limit = 30):
    return await current.workspace.orders.reviews(
        current.actor, after=str(after) if after else None, limit=limit
    )


@router.post("/result-reviews/{id}/acknowledge")
async def acknowledge(id: UUID, current: Current, key: Key, match: Match = None):
    return await run(current, "result.acknowledge", key, id=id, match=match)


@router.post("/result-reviews/{id}/resolve")
async def resolve(id: UUID, body: ResolveInput, current: Current, key: Key, match: Match = None):
    return await run(current, "result.resolve", key, body, id, match)


@router.post("/result-reviews/{id}/take")
async def take(id: UUID, current: Current, key: Key, match: Match = None):
    return await run(current, "result.take", key, id=id, match=match)
