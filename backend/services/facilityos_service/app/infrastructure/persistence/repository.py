from dataclasses import asdict, fields
from datetime import UTC, datetime

from sqlalchemy import and_, delete, func, or_, select, tuple_, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.domain.administration import ADMIN_RECORDS
from app.domain.chart import CHART_RECORDS
from app.domain.errors import RuleViolation, require
from app.domain.escalation import ESCALATION_RECORDS
from app.domain.frontdoor import FRONT_DOOR_RECORDS
from app.domain.orders import OPEN_ORDER, OPEN_REVIEW, ORDER_RECORDS
from app.domain.prescribing import PRESCRIBING_RECORDS
from app.domain.records import RECORD_TYPES, Record
from app.domain.scheduling import SCHEDULING_RECORDS

from .chart_models import ChartReviewRow
from .escalation_models import EscalationRow, NotificationRow
from .frontdoor_models import IdentityReviewRow, PatientIdentifierRow
from .models import MODEL_TYPES, MembershipRow, PatientRow, ScopeRow, TaskRow, VisitRow
from .order_models import OrderRow, ResultReviewRow

DOMAIN_TYPES = (
    RECORD_TYPES
    | ADMIN_RECORDS
    | CHART_RECORDS
    | FRONT_DOOR_RECORDS
    | ESCALATION_RECORDS
    | SCHEDULING_RECORDS
    | ORDER_RECORDS
    | PRESCRIBING_RECORDS
)
# Evidence that is only ever appended.
IMMUTABLE = {
    "signed_note",
    "observation",
    "credential_review",
    "triage",
    "visit_route",
    "lab_result",
    "demographic_change",
    "issued_prescription",
} | set(CHART_RECORDS)


def domain(row) -> Record:
    cls = DOMAIN_TYPES[row.__tablename__.removeprefix("fos_")]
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
        # Pending orders and unreviewed results keep their owner's access like open tasks do.
        orders = select(OrderRow.visit_id).where(
            OrderRow.owner_id == member.id, OrderRow.status.in_(sorted(OPEN_ORDER))
        )
        reviews = select(ResultReviewRow.visit_id).where(
            ResultReviewRow.owner_id == member.id, ResultReviewRow.status.in_(sorted(OPEN_REVIEW))
        )
        return or_(
            VisitRow.id.in_(owned),
            VisitRow.id.in_(work),
            VisitRow.id.in_(orders),
            VisitRow.id.in_(reviews),
        )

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

    async def patient_search(self, member, *, tokens, mrn, identifiers, after, limit):
        """Same visibility as the directory; a search never widens a care scope."""

        def like(value):
            escaped = value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            return "%" + escaped + "%"

        by_identifier = select(PatientIdentifierRow.patient_id).where(
            PatientIdentifierRow.facility_id == member.facility_id,
            PatientIdentifierRow.status == "active",
            PatientIdentifierRow.normalized.in_(identifiers),
        )
        matches = [
            func.lower(PatientRow.mrn).like(like(mrn), escape="\\"),
            PatientRow.id.in_(by_identifier),
        ]
        if tokens:
            matches.append(and_(*(PatientRow.name_key.like(like(t), escape="\\") for t in tokens)))
        statement = select(PatientRow).where(
            PatientRow.facility_id == member.facility_id, or_(*matches)
        )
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

    async def patient_candidates(
        self, facility_id, *, name_key, date_of_birth, strong, phones, limit
    ):
        """Rows that each carry a match reason, so the limit never hides a candidate."""

        def holders(identifiers):
            return select(PatientIdentifierRow.patient_id).where(
                PatientIdentifierRow.facility_id == facility_id,
                PatientIdentifierRow.status == "active",
                tuple_(PatientIdentifierRow.system, PatientIdentifierRow.normalized).in_(
                    sorted(identifiers)
                ),
            )

        matches = [PatientRow.id.in_(holders(strong))] if strong else []
        if name_key:
            same_person = [PatientRow.date_of_birth.is_(None)]
            if date_of_birth:
                same_person.append(PatientRow.date_of_birth == date_of_birth)
            else:
                same_person = [PatientRow.name_key == name_key]
            if phones:
                same_person.append(PatientRow.id.in_(holders(phones)))
            matches.append(and_(PatientRow.name_key == name_key, or_(*same_person)))
        if not matches:
            return []
        statement = (
            select(PatientRow)
            .where(PatientRow.facility_id == facility_id, or_(*matches))
            .order_by(PatientRow.id)
            .limit(limit)
        )
        return [domain(r) for r in await self.session.scalars(statement)]

    async def identity_reviews(self, patient_id, facility_id):
        statement = (
            select(IdentityReviewRow)
            .where(
                IdentityReviewRow.facility_id == facility_id,
                or_(
                    IdentityReviewRow.patient_id == patient_id,
                    IdentityReviewRow.candidate_id == patient_id,
                ),
            )
            .order_by(IdentityReviewRow.opened_at, IdentityReviewRow.id)
        )
        return [domain(r) for r in await self.session.scalars(statement)]

    async def queue_page(self, facility_id, *, service, after, limit):
        """Waiting arrivals by priority, then arrival; stable under equal timestamps."""
        order = (VisitRow.queue_priority, VisitRow.registered_at, VisitRow.id)
        statement = select(VisitRow).where(
            VisitRow.facility_id == facility_id, VisitRow.status == "registered"
        )
        if service:
            statement = statement.where(VisitRow.service == service)
        if after:
            statement = statement.where(tuple_(*order) > tuple_(*after))
        return [
            domain(r) for r in await self.session.scalars(statement.order_by(*order).limit(limit))
        ]

    async def recent_visits(self, member, patient_id, *, after, limit):
        """Authorized visits, newest first; the cursor follows the same order."""
        order = (VisitRow.registered_at, VisitRow.id)
        statement = select(VisitRow).where(
            VisitRow.facility_id == member.facility_id,
            VisitRow.patient_id == patient_id,
            self.visit_visibility(member),
        )
        if after:
            statement = statement.where(tuple_(*order) < tuple_(*after))
        statement = statement.order_by(*(c.desc() for c in order)).limit(limit)
        return [domain(r) for r in await self.session.scalars(statement)]

    async def roster_page(self, facility_id, *, service, after, limit):
        """On-duty clinicians by identifier; current eligibility is decided by the caller."""
        statement = select(MembershipRow).where(
            MembershipRow.facility_id == facility_id,
            MembershipRow.role == "clinician",
            MembershipRow.active.is_(True),
            MembershipRow.on_duty.is_(True),
        )
        if service:
            statement = statement.where(MembershipRow.service == service)
        if after:
            statement = statement.where(MembershipRow.id > after)
        return [
            domain(r)
            for r in await self.session.scalars(statement.order_by(MembershipRow.id).limit(limit))
        ]

    async def count(self, kind: str, **filters) -> int:
        model = MODEL_TYPES[kind]
        statement = select(func.count()).select_from(model)
        for key, value in filters.items():
            statement = statement.where(getattr(model, key) == value)
        return await self.session.scalar(statement)

    async def active_load(self, member_id: str) -> int:
        """Visits a clinician is currently responsible for; completed visits do not count."""
        return await self.session.scalar(
            select(func.count())
            .select_from(ScopeRow)
            .join(VisitRow, VisitRow.id == ScopeRow.visit_id)
            .where(
                ScopeRow.holder_id == member_id,
                ScopeRow.ended_at.is_(None),
                VisitRow.status == "active",
            )
        )

    async def session_page(self, facility_id, *, service, starting, after, limit):
        model = MODEL_TYPES["clinic_session"]
        order = (model.starts_at, model.id)
        statement = select(model).where(model.facility_id == facility_id, model.ends_at >= starting)
        if service:
            statement = statement.where(model.service == service)
        if after:
            statement = statement.where(tuple_(*order) > tuple_(*after))
        return [
            domain(r) for r in await self.session.scalars(statement.order_by(*order).limit(limit))
        ]

    async def escalation_page(self, facility_id, *, service, after, limit):
        """Open escalations of one service, longest overdue first."""
        order = (EscalationRow.due_at, EscalationRow.id)
        statement = select(EscalationRow).where(
            EscalationRow.facility_id == facility_id,
            EscalationRow.service == service,
            EscalationRow.status == "open",
        )
        if after:
            statement = statement.where(tuple_(*order) > tuple_(*after))
        return [
            domain(r) for r in await self.session.scalars(statement.order_by(*order).limit(limit))
        ]

    async def lab_page(self, facility_id, *, service, after, limit, reported=False):
        """Open orders oldest first, or reported orders newest first."""
        order = (OrderRow.requested_at, OrderRow.id)
        statement = select(OrderRow).where(
            OrderRow.facility_id == facility_id,
            OrderRow.performing_service == service,
            OrderRow.status.in_(["reported"] if reported else sorted(OPEN_ORDER)),
        )
        if after:
            position = tuple_(*order)
            statement = statement.where(
                position < tuple_(*after) if reported else position > tuple_(*after)
            )
        ordering = [c.desc() for c in order] if reported else order
        return [
            domain(r)
            for r in await self.session.scalars(statement.order_by(*ordering).limit(limit))
        ]

    async def review_page(self, owner_id, *, after, limit):
        statement = select(ResultReviewRow).where(
            ResultReviewRow.owner_id == owner_id,
            ResultReviewRow.status.in_(sorted(OPEN_REVIEW)),
        )
        if after:
            statement = statement.where(ResultReviewRow.id > after)
        return [
            domain(r)
            for r in await self.session.scalars(statement.order_by(ResultReviewRow.id).limit(limit))
        ]

    async def notification_page(self, recipient_id, *, unread, after, limit):
        """A member's notices, newest first."""
        order = (NotificationRow.created_at, NotificationRow.id)
        statement = select(NotificationRow).where(NotificationRow.recipient_id == recipient_id)
        if unread:
            statement = statement.where(NotificationRow.read_at.is_(None))
        if after:
            statement = statement.where(tuple_(*order) < tuple_(*after))
        statement = statement.order_by(*(c.desc() for c in order)).limit(limit)
        return [domain(r) for r in await self.session.scalars(statement)]

    async def escalation_counts(self, facility_id):
        raised = EscalationRow.level == 2
        statement = (
            select(
                EscalationRow.service,
                func.count(),
                func.count(EscalationRow.acknowledged_at),
                func.min(EscalationRow.due_at),
                func.count().filter(raised),
                func.count().filter(raised, EscalationRow.escalated_to.is_(None)),
            )
            .where(EscalationRow.facility_id == facility_id, EscalationRow.status == "open")
            .group_by(EscalationRow.service)
            .order_by(EscalationRow.service)
        )
        return [tuple(row) for row in await self.session.execute(statement)]

    async def accessible_visits(self, member, patient_id, *, after=None, limit=None, visit_id=None):
        statement = select(VisitRow).where(
            VisitRow.facility_id == member.facility_id,
            VisitRow.patient_id == patient_id,
            self.visit_visibility(member),
        )
        if visit_id:
            statement = statement.where(VisitRow.id == visit_id)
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

    async def delete(self, kind: str, **filters) -> int:
        """Delete mutable rows (never clinical evidence: immutable kinds refuse)."""
        if kind in IMMUTABLE:
            raise RuleViolation("immutable_clinical_record", 409)
        model = MODEL_TYPES[kind]
        statement = delete(model)
        for key, value in filters.items():
            statement = statement.where(getattr(model, key) == value)
        result = await self.session.execute(statement.execution_options(synchronize_session=False))
        return int(result.rowcount or 0)

    async def save(self, record: Record, *, new: bool = False) -> None:
        model = MODEL_TYPES[record.kind]
        if new:
            self.session.add(model(**asdict(record)))
        else:
            if record.kind in IMMUTABLE:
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
