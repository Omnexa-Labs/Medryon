"""Orders and owned result review. Fulfilment lives in the laboratory workflow."""

from app.domain.errors import require
from app.domain.escalation import Escalation
from app.domain.orders import OPEN_ORDER, OPEN_REVIEW, Order, ResultReview
from app.domain.policies import eligible

from .commands import Commands, Context, public
from .escalation import announce, settle
from .frontdoor import summary
from .queries import Queries

SUBJECT = "result_unacknowledged"


async def open_work(records, facility_id: str, member_id: str, visit_id: str | None = None):
    """Orders awaiting fulfilment and results awaiting review that a member is accountable for."""
    filters = {"facility_id": facility_id, "owner_id": member_id}
    if visit_id:
        filters["visit_id"] = visit_id
    orders = [o for o in await records.find("order", **filters) if o.status in OPEN_ORDER]
    reviews = [r for r in await records.find("result_review", **filters) if r.status in OPEN_REVIEW]
    return orders, reviews


async def transfer_work(c: Context, sender_id: str, receiver_id: str, visit_id=None) -> None:
    """Accepted responsibility carries pending orders and unreviewed results with it."""
    orders, reviews = await open_work(c.uow.records, c.actor.facility_id, sender_id, visit_id)
    for record in (*orders, *reviews):
        record.owner_id = receiver_id
        await c.change(record)


async def create_order(c: Context) -> Order:
    from .administration import enabled_service

    visit = await c.load("visit", c.command.target_id)
    p = c.command.payload
    require(visit.status == "active", "visit_not_active", 409)
    await c.owns(visit.id)
    await enabled_service(c.uow.records, c.actor.facility_id, p["performing_service"])
    if p.get("encounter_id"):
        encounter = await c.load("encounter", p["encounter_id"])
        require(
            encounter.visit_id == visit.id and encounter.author_id == c.member.id,
            "patient_context_mismatch",
            409,
        )
    order = Order(
        facility_id=visit.facility_id,
        patient_id=visit.patient_id,
        visit_id=visit.id,
        requester_id=c.member.id,
        requester_service=c.member.service,
        owner_id=c.member.id,
        requested_at=c.at,
        **p,
    )
    await c.uow.records.save(order, new=True)
    return order


async def cancel_order(c: Context) -> Order:
    order = await c.load("order", c.command.target_id)
    # Once the laboratory has the specimen, stopping the work is the laboratory's decision.
    require(order.status in {"requested", "collected"}, "order_not_cancellable", 409)
    order.status, order.ended_at, order.ended_by = "cancelled", c.at, c.member.id
    order.ended_reason = c.command.payload["reason"]
    await c.change(order)
    return order


async def acknowledge(c: Context) -> ResultReview:
    """The owner records having seen this result version. The review stays open until resolved."""
    review = await c.load("result_review", c.command.target_id)
    require(review.status == "open", "result_review_not_open", 409)
    review.status, review.acknowledged_by, review.acknowledged_at = (
        "acknowledged",
        c.member.id,
        c.at,
    )
    await c.change(review)
    await settle(c, SUBJECT, review.id, "result_acknowledged")
    return review


async def resolve(c: Context) -> ResultReview:
    """Close with the action taken, or an explicit reason why none was needed."""
    review = await c.load("result_review", c.command.target_id)
    require(review.status in OPEN_REVIEW, "result_review_not_open", 409)
    p = c.command.payload
    if review.acknowledged_at is None:
        review.acknowledged_by, review.acknowledged_at = c.member.id, c.at
    review.status, review.resolved_by, review.resolved_at = "resolved", c.member.id, c.at
    review.outcome, review.resolution = p["outcome"], p["evidence"]
    await c.change(review)
    await settle(c, SUBJECT, review.id, "result_resolved")
    return review


async def take(c: Context) -> ResultReview:
    """An eligible clinician of the service takes over a review that was escalated unanswered."""
    review = await c.load("result_review", c.command.target_id)
    require(review.status == "open", "result_review_not_open", 409)
    eligible(c.member, c.at)
    require(
        c.member.role == "clinician"
        and c.member.service == review.service
        and c.member.id != review.owner_id,
        "receiver_ineligible",
        403,
    )
    escalated = await c.uow.records.find(
        "escalation", subject_kind=SUBJECT, subject_id=review.id, status="open"
    )
    # Without an open escalation the result belongs to its owner alone.
    require(bool(escalated), "result_review_not_escalated", 409)
    review.owner_id = c.member.id
    await c.change(review)
    return review


async def create_review(c: Context, order: Order, result) -> ResultReview:
    """Called in the verifying transaction, so a verified result always has an owner."""
    for earlier in await c.uow.records.find("result_review", order_id=order.id):
        if earlier.status in OPEN_REVIEW:
            # An acknowledgement of the earlier version does not cover the amendment.
            earlier.status = "superseded"
            await c.change(earlier)
            await settle(c, SUBJECT, earlier.id, "result_amended")
    # Responsibility may have moved since the order was reported; the current holder owns it.
    scopes = await c.uow.records.find(
        "scope", visit_id=order.visit_id, service=order.requester_service, ended_at=None
    )
    owner_id = scopes[0].holder_id if scopes else order.owner_id
    review = ResultReview(
        facility_id=order.facility_id,
        patient_id=order.patient_id,
        visit_id=order.visit_id,
        order_id=order.id,
        result_id=result.id,
        result_revision=result.revision,
        critical=result.critical,
        owner_id=owner_id,
        service=order.requester_service,
        created_at=c.at,
    )
    await c.uow.records.save(review, new=True)
    if result.critical:
        # A critical result is raised to the whole service at once, not after a wait.
        escalation = Escalation(
            facility_id=order.facility_id,
            patient_id=order.patient_id,
            visit_id=order.visit_id,
            service=review.service,
            subject_kind=SUBJECT,
            subject_id=review.id,
            due_at=c.at,
            opened_at=c.at,
        )
        await c.uow.records.save(escalation, new=True)
        await announce(c.uow.records, escalation, [review.owner_id], c.at, "critical_result")
    else:
        from .notifications import notify

        await notify(c.uow.records, review, review.owner_id, "result_ready", c.at)
    return review


def install(commands: Commands) -> None:
    commands.register("order.create", create_order, "visit", scope_required=True)
    commands.register("order.cancel", cancel_order, "order")
    commands.register("result.acknowledge", acknowledge, "result_review")
    commands.register("result.resolve", resolve, "result_review")
    commands.register("result.take", take, "result_review")


class OrderQueries:
    def __init__(self, queries: Queries):
        self.queries = queries

    async def reviews(self, actor, *, after, limit) -> dict:
        """Result reviews the member owns and has not closed."""
        async with self.queries.uow_factory() as uow:
            member = await self.queries.prepare(uow, actor, "result.acknowledge")
            rows = await uow.records.review_page(member.id, after=after, limit=limit + 1)
            items = []
            for review in rows[:limit]:
                order = await uow.records.get("order", review.order_id)
                patient = await uow.records.get("patient", review.patient_id)
                items.append(
                    {**public(review), "test_name": order.test_name, "patient": summary(patient)}
                )
            return {
                "items": items,
                "next_cursor": rows[limit - 1].id if len(rows) > limit else None,
            }
