"""Structured chart workflows; HTTP and persistence remain adapters."""

from app.domain.chart import FACT_TYPES, MAX_SECTION_HEADS, ChartReview, current_concern
from app.domain.errors import require
from app.domain.policies import authorize
from app.domain.records import identifier, now

from .commands import Context, digest, public


async def heads(records, kind, patient_id, facility_id):
    rows = await records.fact_heads(kind, patient_id, facility_id, limit=MAX_SECTION_HEADS + 1)
    require(len(rows) <= MAX_SECTION_HEADS, "chart_section_capacity_exceeded", 409)
    return rows


def snapshot(rows):
    return digest(sorted(r.id for r in rows))


async def require_care(records, member, patient_id):
    visits = await records.accessible_visits(member, patient_id)
    require(bool(visits), "resource_unavailable", 404)
    return visits


def install(commands):
    def handler(kind):
        async def record(c: Context):
            visit = await c.load("visit", c.command.target_id)
            p = c.command.payload
            require(visit.status in {"registered", "active"}, "visit_closed", 409)
            require(p["effective_at"] <= c.at, "future_effective_time", 422)
            if c.member.role == "nurse":
                require(
                    p["certainty"] == "unconfirmed" and p["source"] != "clinician",
                    "clinical_confirmation_required",
                    403,
                )
            root_id, revision = identifier(), 1
            if p.get("amends_id"):
                previous = await c.load(kind, p["amends_id"])
                require(previous.patient_id == visit.patient_id, "patient_context_mismatch", 409)
                require(
                    bool(p.get("correction_reason", "").strip()), "correction_reason_required", 422
                )
                require(
                    not await c.uow.records.find(kind, amends_id=previous.id),
                    "fact_already_superseded",
                    409,
                )
                if c.member.role == "nurse":
                    require(
                        previous.performer_role == "nurse" and previous.certainty == "unconfirmed",
                        "clinical_confirmation_required",
                        403,
                    )
                root_id, revision = previous.root_id, previous.revision + 1
                if kind == "condition":
                    require(
                        previous.classification == p["classification"]
                        and previous.encounter_id == p.get("encounter_id"),
                        "diagnosis_context_immutable",
                        409,
                    )
            else:
                require(p["status"] != "entered_in_error", "correction_required", 422)
            if (
                kind == "condition"
                and p["classification"] == "encounter_diagnosis"
                and not p.get("amends_id")
            ):
                encounter = await c.load("encounter", p["encounter_id"])
                require(
                    encounter.patient_id == visit.patient_id and encounter.visit_id == visit.id,
                    "patient_context_mismatch",
                    409,
                )
                require(
                    encounter.author_id == c.member.id and encounter.status == "in_progress",
                    "open_encounter_required",
                    409,
                )
            # A tombstone cannot quietly substitute different clinical content.
            if p["status"] == "entered_in_error":
                for name, value in p.items():
                    if name not in {"status", "amends_id", "correction_reason"}:
                        require(
                            value == getattr(previous, name), "error_marker_content_changed", 422
                        )
            existing = await heads(c.uow.records, kind, visit.patient_id, visit.facility_id)
            require(
                p.get("amends_id") or len(existing) < MAX_SECTION_HEADS,
                "chart_section_capacity_exceeded",
                409,
            )
            fact = FACT_TYPES[kind](
                id=root_id if revision == 1 else identifier(),
                root_id=root_id,
                revision=revision,
                facility_id=visit.facility_id,
                patient_id=visit.patient_id,
                visit_id=visit.id,
                performer_id=c.member.id,
                performer_role=c.member.role,
                performer_name=c.member.display_name or c.member.role,
                recorded_at=c.at,
                **p,
            )
            await c.uow.records.save(fact, new=True)
            await c.touch_chart(visit.patient_id)
            return fact

        return record

    for kind in FACT_TYPES:
        commands.register(kind + ".record", handler(kind), "visit")

    async def review(c: Context):
        visit = await c.load("visit", c.command.target_id)
        p = c.command.payload
        require(visit.status in {"registered", "active"}, "visit_closed", 409)
        # A general review privilege does not elevate section privileges.
        authorize(c.member, c.actor, p["section"] + ".record", c.at)
        if c.member.role == "nurse":
            require(p["source"] != "clinician", "clinical_confirmation_required", 403)
        rows = await heads(c.uow.records, p["section"], visit.patient_id, visit.facility_id)
        require(snapshot(rows) == p["facts_hash"], "chart_review_stale", 409)
        if p["decision"] == "none_reported":
            require(
                not any(current_concern(r) for r in rows), "current_facts_require_resolution", 409
            )
        if p["decision"] == "reviewed":
            require(bool(rows), "explicit_empty_review_required", 422)
        result = ChartReview(
            facility_id=visit.facility_id,
            patient_id=visit.patient_id,
            visit_id=visit.id,
            performer_id=c.member.id,
            performer_role=c.member.role,
            performer_name=c.member.display_name or c.member.role,
            fact_ids=sorted(r.id for r in rows),
            recorded_at=c.at,
            **p,
        )
        await c.uow.records.save(result, new=True)
        await c.touch_chart(visit.patient_id)
        return result

    commands.register("chart.review", review, "visit")


async def summary(records, patient_id, facility_id, visits):
    result = {}
    reviews = await records.chart_reviews(patient_id, facility_id, [v.id for v in visits])
    for kind in FACT_TYPES:
        rows = await heads(records, kind, patient_id, facility_id)
        facts_hash = snapshot(rows)
        result[kind] = {
            "items": [public(r) for r in rows],
            "facts_hash": facts_hash,
            "reviews": [
                {**public(r), "stale": r.facts_hash != facts_hash}
                for r in reviews
                if r.section == kind
            ],
        }
    return result


class ChartQueries:
    def __init__(self, queries):
        self.queries = queries

    async def history(self, actor, kind, id, *, after, limit):
        require(kind in FACT_TYPES, "resource_unavailable", 404)
        async with self.queries.uow_factory() as uow:
            member = await self.queries.prepare(uow, actor, "chart.read")
            fact = await uow.records.get(kind, id)
            require(fact.facility_id == actor.facility_id, "resource_unavailable", 404)
            await uow.lock_patient(fact.patient_id, actor.facility_id)
            authorize(member, actor, "chart.read", now())
            await require_care(uow.records, member, fact.patient_id)
            await uow.audit_read(
                actor, "chart.history", fact.root_id, fact.revision, fact.patient_id
            )
            rows = await uow.records.fact_history(
                kind,
                fact.root_id,
                fact.patient_id,
                actor.facility_id,
                after=after,
                limit=limit + 1,
            )
            return {
                "items": [public(r) for r in rows[:limit]],
                "next_cursor": str(rows[limit - 1].revision) if len(rows) > limit else None,
            }
