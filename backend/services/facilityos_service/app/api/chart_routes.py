from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from .chart_schemas import (
    AllergyInput,
    ConditionInput,
    HistoryInput,
    MedicationInput,
    ReviewInput,
    Section,
)
from .routes import Current, Key, Limit, Match, run

router = APIRouter(prefix="/v1/facilityos")


@router.post("/visits/{id}/allergies", status_code=201)
async def allergy(id: UUID, body: AllergyInput, current: Current, key: Key, match: Match = None):
    return await run(current, "allergy.record", key, body, id, match)


@router.post("/visits/{id}/medications", status_code=201)
async def medication(
    id: UUID, body: MedicationInput, current: Current, key: Key, match: Match = None
):
    return await run(current, "medication.record", key, body, id, match)


@router.post("/visits/{id}/history", status_code=201)
async def history(id: UUID, body: HistoryInput, current: Current, key: Key, match: Match = None):
    return await run(current, "history.record", key, body, id, match)


@router.post("/visits/{id}/conditions", status_code=201)
async def condition(
    id: UUID, body: ConditionInput, current: Current, key: Key, match: Match = None
):
    return await run(current, "condition.record", key, body, id, match)


@router.post("/visits/{id}/chart-reviews", status_code=201)
async def review(id: UUID, body: ReviewInput, current: Current, key: Key, match: Match = None):
    return await run(current, "chart.review", key, body, id, match)


@router.get("/chart-facts/{section}/{id}/history")
async def fact_history(
    section: Section,
    id: UUID,
    current: Current,
    after: Annotated[int, Query(ge=0)] = 0,
    limit: Limit = 30,
):
    return await current.workspace.chart.history(
        current.actor, section, str(id), after=after, limit=limit
    )
