from dataclasses import asdict, fields
from datetime import UTC, datetime

from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.domain.administration import ADMIN_RECORDS
from app.domain.chart import CHART_RECORDS
from app.domain.errors import RuleViolation, require
from app.domain.records import RECORD_TYPES, Record

from .chart_models import ChartReviewRow
from .models import MODEL_TYPES, MembershipRow, PatientRow, ScopeRow, TaskRow, VisitRow


def domain(row) -> Record:
    cls = (RECORD_TYPES | ADMIN_RECORDS | CHART_RECORDS)[row.__tablename__.removeprefix("fos_")]
    values = {f.name: getattr(row, f.name) for f in fields(cls)}
    # SQLite test storage loses timezone metadata; the API always requires offsets.
    for name, value in values.items():
        if isinstance(value, datetime) and value.tzinfo is None:
            values[name] = value.replace(tzinfo=UTC)
    return cls(**values)


class SqlRepository:
    def __init__(self, session: AsyncSession):
        self.session = session

    async def lock_memberships(self, ids: list[str]) -> None:
        for id in ids:
            await self.session.execute(
                select(MembershipRow.id).where(MembershipRow.id == id).with_for_update()
            )

    def visit_visibility(self, member):
        if member.role == "registrar":
            return VisitRow.facility_id == member.facility_id
        if member.role == "nurse":
            return and_(
                VisitRow.status.in_(["registered", "active"]), VisitRow.service == member.service
            )
        owned = select(ScopeRow.visit_id).where(
            ScopeRow.holder_id == member.id, ScopeRow.ended_at.is_(None)
        )
        work = select(TaskRow.visit_id).where(
            TaskRow.owner_id == member.id, TaskRow.status != "completed"
        )
        return or_(VisitRow.id.in_(owned), VisitRow.id.in_(work))

    async def patient_page(self, member, *, after, limit):
        statement = select(PatientRow).where(PatientRow.facility_id == member.facility_id)
        if member.role != "registrar":
            visible = select(VisitRow.patient_id).where(
                VisitRow.facility_id == member.facility_id, self.visit_visibility(member)
            )
            statement = statement.where(PatientRow.id.in_(visible))
        if after:
            statement = statement.where(PatientRow.id > after)
        return [
            domain(r)
            for r in await self.session.scalars(statement.order_by(PatientRow.id).limit(limit))
        ]

    async def accessible_visits(self, member, patient_id, *, after=None, limit=None):
        statement = select(VisitRow).where(
            VisitRow.facility_id == member.facility_id,
            VisitRow.patient_id == patient_id,
            self.visit_visibility(member),
        )
        if after:
            statement = statement.where(VisitRow.id > after)
        statement = statement.order_by(VisitRow.id)
        if limit:
            statement = statement.limit(limit)
        return [domain(r) for r in await self.session.scalars(statement)]

    async def work_page(self, member, *, after, limit):
        statement = select(TaskRow).where(
            TaskRow.facility_id == member.facility_id,
            TaskRow.owner_id == member.id,
            TaskRow.status != "completed",
        )
        if after:
            statement = statement.where(TaskRow.id > after)
        return [
            domain(r)
            for r in await self.session.scalars(statement.order_by(TaskRow.id).limit(limit))
        ]

    async def page(self, kind: str, *, after=None, limit=51, **filters):
        model = MODEL_TYPES[kind]
        statement = select(model)
        for key, value in filters.items():
            statement = statement.where(getattr(model, key) == value)
        if after:
            statement = statement.where(model.id > after)
        return [
            domain(r) for r in await self.session.scalars(statement.order_by(model.id).limit(limit))
        ]

    async def get(self, kind: str, id: str) -> Record:
        model = MODEL_TYPES[kind]
        row = (
            await self.session.execute(
                select(model).where(model.id == id).execution_options(populate_existing=True)
            )
        ).scalar_one_or_none()
        require(row is not None, "resource_unavailable", 404)
        return domain(row)

    async def find(self, kind: str, **filters) -> list[Record]:
        model = MODEL_TYPES[kind]
        statement = select(model)
        for key, value in filters.items():
            statement = statement.where(getattr(model, key) == value)
        return [
            domain(row) for row in (await self.session.scalars(statement.order_by(model.id))).all()
        ]

    async def save(self, record: Record, *, new: bool = False) -> None:
        model = MODEL_TYPES[record.kind]
        if new:
            self.session.add(model(**asdict(record)))
        else:
            if record.kind in {"signed_note", "observation", "credential_review", *CHART_RECORDS}:
                raise RuleViolation("immutable_clinical_record", 409)
            changed = await self.session.execute(
                update(model)
                .where(model.id == record.id, model.version == record.version - 1)
                .values(**asdict(record))
                .execution_options(synchronize_session=False)
            )
            require(changed.rowcount == 1, "version_conflict", 412)
        await self.session.flush()

    async def fact_heads(self, kind, patient_id, facility_id, *, limit):
        model = MODEL_TYPES[kind]
        successor = aliased(model)
        exists = select(successor.id).where(successor.amends_id == model.id).exists()
        statement = (
            select(model)
            .where(model.patient_id == patient_id, model.facility_id == facility_id, ~exists)
            .order_by(model.recorded_at, model.id)
            .limit(limit)
        )
        return [domain(r) for r in await self.session.scalars(statement)]

    async def fact_history(self, kind, root_id, patient_id, facility_id, *, after, limit):
        model = MODEL_TYPES[kind]
        statement = (
            select(model)
            .where(
                model.root_id == root_id,
                model.patient_id == patient_id,
                model.facility_id == facility_id,
                model.revision > after,
            )
            .order_by(model.revision)
            .limit(limit)
        )
        return [domain(r) for r in await self.session.scalars(statement)]

    async def chart_reviews(self, patient_id, facility_id, visit_ids):
        model = ChartReviewRow
        ranked = (
            select(
                model.id,
                func.row_number()
                .over(
                    partition_by=(model.visit_id, model.section),
                    order_by=(model.recorded_at.desc(), model.id.desc()),
                )
                .label("position"),
            )
            .where(
                model.patient_id == patient_id,
                model.facility_id == facility_id,
                model.visit_id.in_(visit_ids),
            )
            .subquery()
        )
        statement = (
            select(model).join(ranked, ranked.c.id == model.id).where(ranked.c.position == 1)
        )
        return [domain(r) for r in await self.session.scalars(statement)]
