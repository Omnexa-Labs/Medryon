"""RabbitMQ topic-exchange event bus with DLQ + retry capping.

Audit finding B-19: failed handlers used to silently drop the message
(default `async with message.process()` requeues on exception, leading
to infinite retry on a poison-pill payload). This module now:

  1. Declares each subscriber's queue with a dead-letter exchange (DLX)
     pointing at a per-queue DLQ.
  2. Counts redeliveries via the `x-death` header that RabbitMQ adds
     when a message is requeued.
  3. After `max_retries` attempts, rejects without requeue — the message
     routes to the DLQ via the DLX. Operators can inspect, fix, and
     replay from the DLQ separately.

The exchange name and routing-key convention are unchanged
(`medapp.events` topic + `routing_key == event.type`).

Tracing: every publish is a PRODUCER span whose W3C `traceparent` (and
`tracestate`) is written into the AMQP message headers; every delivery is
a CONSUMER span parented on it, and the handler runs inside that span, so
the HTTP calls and outbox writes it makes join the publisher's trace. A
requeued or redelivered message keeps its headers, so each attempt is a
sibling consumer span under the same producer (`medapp.delivery_attempt`
says which). This is explicit rather than
`opentelemetry-instrumentation-aio-pika`: that instrumentor reaches into
aio-pika private attributes, cannot see the handler's outcome (we catch
and reject inside the callback) and records the broker host; here the
span carries the event id and the failure type, and nothing from the body.
The broker is internal, so consumers trust the producer's sampling
decision. Baggage is never propagated.
"""

from __future__ import annotations

import json
import logging
from collections.abc import Awaitable, Callable

import aio_pika
from opentelemetry import trace
from opentelemetry.trace import Span, SpanKind, Status, StatusCode
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator

from ..erasure.fence import ErasureFenced, subject_context
from .schema import DomainEvent

logger = logging.getLogger(__name__)

# W3C trace context only. Not the global propagator: an edge process (the
# gateway) disables extraction from HTTP clients, but the broker is ours.
_PROPAGATOR = TraceContextTextMapPropagator()
_MESSAGING_SYSTEM = "rabbitmq"

Handler = Callable[[DomainEvent], Awaitable[None]]

# When a message is nacked-no-requeue, RabbitMQ routes it via the configured
# dead-letter exchange. We use one DLX for the whole platform; each
# subscriber's main queue points at it, and a per-queue DLQ binds to the
# DLX for inspection / replay.
DEFAULT_DLX = "medapp.events.dlx"
DEFAULT_MAX_RETRIES = 3


class EventBus:
    def __init__(
        self,
        amqp_url: str,
        exchange_name: str = "medapp.events",
        dlx_name: str = DEFAULT_DLX,
        max_retries: int = DEFAULT_MAX_RETRIES,
        reliable_publish: bool = False,
    ) -> None:
        self._amqp_url = amqp_url
        self._exchange_name = exchange_name
        self._dlx_name = dlx_name
        self._max_retries = max_retries
        self._reliable_publish = reliable_publish
        self._connection: aio_pika.RobustConnection | None = None
        self._exchange: aio_pika.abc.AbstractExchange | None = None
        self._dlx: aio_pika.abc.AbstractExchange | None = None

    async def connect(self) -> None:
        self._connection = await aio_pika.connect_robust(self._amqp_url)
        channel = await self._connection.channel(
            publisher_confirms=True, on_return_raises=self._reliable_publish
        )
        self._exchange = await channel.declare_exchange(
            self._exchange_name, aio_pika.ExchangeType.TOPIC, durable=True
        )
        # The DLX is fanout — every dead-lettered message goes to whatever
        # queues bind to it. Per-subscriber DLQs bind with the original
        # routing key so operators can correlate.
        self._dlx = await channel.declare_exchange(
            self._dlx_name, aio_pika.ExchangeType.FANOUT, durable=True
        )

    async def _ensure_connected(self) -> None:
        """Connect if we never did, or if the connection has since closed.

        `aio_pika.connect_robust` recovers a connection it has ALREADY made, so
        it handles a broker bounce on its own. What it cannot do is recover from
        a connect that never succeeded — and that was the real hole: a service
        booting before RabbitMQ took the failure once, its caller stored `None`,
        and `publish()` was a silent no-op for the life of the process.

        This makes the first successful publish do the connecting. Cheap: after
        the first call `_exchange` is set and this is two attribute reads.
        """
        if (
            self._exchange is not None
            and self._connection is not None
            and not self._connection.is_closed
        ):
            return
        await self.connect()

    async def publish(self, event: DomainEvent, routing_key: str | None = None) -> None:
        # NOT an assert. Asserting "not connected" turns a recoverable broker
        # blip into a 500 on whatever request happened to be publishing, and
        # asserts vanish under -O.
        key = routing_key or event.type
        with _tracer().start_as_current_span(
            f"{key} publish",
            kind=SpanKind.PRODUCER,
            attributes={
                "messaging.system": _MESSAGING_SYSTEM,
                "messaging.operation": "publish",
                "messaging.destination.name": self._exchange_name,
                "messaging.rabbitmq.destination.routing_key": key,
                "messaging.message.id": str(event.id),
            },
            record_exception=False,
            set_status_on_exception=False,
        ) as span:
            headers: dict[str, str] = {}
            _PROPAGATOR.inject(headers)
            try:
                await self._ensure_connected()
                assert self._exchange is not None, "EventBus not connected"
                body = event.model_dump_json().encode()
                await self._exchange.publish(
                    aio_pika.Message(
                        body=body,
                        content_type="application/json",
                        headers=headers or None,
                        delivery_mode=(
                            aio_pika.DeliveryMode.PERSISTENT
                            if self._reliable_publish
                            else aio_pika.DeliveryMode.NOT_PERSISTENT
                        ),
                    ),
                    routing_key=key,
                    mandatory=True,
                )
            except Exception as exc:
                _mark_failed(span, exc)
                raise

    async def subscribe(
        self,
        queue_name: str,
        routing_keys: list[str],
        handler: Handler,
        *,
        max_retries: int | None = None,
    ) -> None:
        """Bind a subscriber to one or more routing keys.

        Sets up the main queue with DLX routing AND a paired DLQ named
        `<queue_name>.dlq`. After `max_retries` (default 3) handler
        failures, the message routes to the DLQ — operators replay or
        delete from there.
        """
        assert self._connection is not None and self._exchange is not None
        retries = max_retries if max_retries is not None else self._max_retries
        channel = await self._connection.channel()

        # Main queue: failures route to the DLX via x-dead-letter-exchange.
        # Bind it to the topic exchange for the requested routing keys.
        queue = await channel.declare_queue(
            queue_name,
            durable=True,
            arguments={"x-dead-letter-exchange": self._dlx_name},
        )
        for key in routing_keys:
            await queue.bind(self._exchange, routing_key=key)

        # DLQ: durable queue bound to the DLX so dead-lettered messages
        # are queryable post-hoc. Same name as the source queue + ".dlq".
        dlq_name = f"{queue_name}.dlq"
        dlq = await channel.declare_queue(dlq_name, durable=True)
        await dlq.bind(self._dlx, routing_key=queue_name)

        await queue.consume(self._consumer(queue_name, handler, retries))

    def _consumer(
        self, queue_name: str, handler: Handler, retries: int
    ) -> Callable[[aio_pika.abc.AbstractIncomingMessage], Awaitable[None]]:
        """The delivery callback: trace span, handler, ack / requeue / DLQ."""

        async def _on_message(message: aio_pika.abc.AbstractIncomingMessage) -> None:
            attempt = _count_redeliveries(message) + 1
            parent = _PROPAGATOR.extract(_trace_carrier(message.headers))
            with _tracer().start_as_current_span(
                f"{queue_name} process",
                context=parent,
                kind=SpanKind.CONSUMER,
                attributes={
                    "messaging.system": _MESSAGING_SYSTEM,
                    "messaging.operation": "process",
                    "messaging.destination.name": queue_name,
                    "messaging.rabbitmq.destination.routing_key": str(message.routing_key or ""),
                    "medapp.delivery_attempt": attempt,
                },
                record_exception=False,
                set_status_on_exception=False,
            ) as span:
                await self._handle(message, span, queue_name, handler, retries, attempt)

        return _on_message

    async def _handle(
        self,
        message: aio_pika.abc.AbstractIncomingMessage,
        span: Span,
        queue_name: str,
        handler: Handler,
        retries: int,
        attempt: int,
    ) -> None:
        try:
            payload = json.loads(message.body)
            event = DomainEvent.model_validate(payload)
            span.set_attribute("messaging.message.id", str(event.id))
            # A queued event about an account erased here must not recreate
            # its data: the handler's DB work runs fenced (shared.erasure).
            with subject_context(event.subject):
                await handler(event)
            # Success — ack so the message is removed from the queue.
            await message.ack()
        except ErasureFenced:
            # Not a failure and never retried: the account no longer exists here.
            logger.info(
                "event_dropped_erased_account queue=%s event_id=%s",
                queue_name,
                _maybe_event_id(message),
            )
            await message.ack()
        except Exception as exc:
            _mark_failed(span, exc)
            logger.exception(
                "event_handler_failed queue=%s attempt=%s/%s event_id=%s",
                queue_name,
                attempt,
                retries,
                _maybe_event_id(message),
            )
            if attempt >= retries:
                # Done — reject without requeue so the DLX takes it to
                # the DLQ for human review.
                logger.error(
                    "event_dlq_routed queue=%s attempts=%s event_id=%s",
                    queue_name,
                    attempt,
                    _maybe_event_id(message),
                )
                await message.reject(requeue=False)
            else:
                # Requeue to retry. RabbitMQ adds an entry to x-death
                # on the next delivery; we read it on the next loop.
                await message.reject(requeue=True)

    async def close(self) -> None:
        if self._connection:
            await self._connection.close()


# ── Helpers ─────────────────────────────────────────────────────────────────


def _tracer() -> trace.Tracer:
    # Looked up per call (cheap) so a provider installed after import — or
    # replaced between tests — is the one used.
    return trace.get_tracer(__name__)


def _mark_failed(span: Span, exc: BaseException) -> None:
    """Error status + type only; the message may quote the payload."""
    span.set_status(Status(StatusCode.ERROR))
    span.set_attribute("error.type", type(exc).__name__)


def _trace_carrier(headers: object) -> dict[str, str]:
    """`traceparent`/`tracestate` from AMQP headers (str or bytes values)."""
    carrier: dict[str, str] = {}
    if not isinstance(headers, dict):
        return carrier
    for key in _PROPAGATOR.fields:
        value = headers.get(key)
        if isinstance(value, bytes):
            value = value.decode("ascii", "replace")
        if isinstance(value, str):
            carrier[key] = value
    return carrier


def _count_redeliveries(message: aio_pika.abc.AbstractIncomingMessage) -> int:
    """Count prior delivery attempts from the x-death header.

    RabbitMQ adds an `x-death` array to the headers each time a message
    is dead-lettered (which includes nack-without-requeue and TTL
    expiry). The first entry's `count` is the total redelivery count
    for the queue. Returns 0 for first-time deliveries.
    """
    headers = message.headers or {}
    x_death = headers.get("x-death")
    if not isinstance(x_death, list) or not x_death:
        # Fallback to aio_pika's redelivered flag — true if the broker
        # marked the message as redelivered. Coarser but still useful.
        return 1 if message.redelivered else 0
    first = x_death[0]
    if isinstance(first, dict):
        count = first.get("count")
        if isinstance(count, int):
            return count
    return 0


def _maybe_event_id(message: aio_pika.abc.AbstractIncomingMessage) -> str | None:
    """Best-effort extraction of the event_id for log correlation. Returns
    None if the payload isn't parseable as JSON — we don't want logging
    to itself throw."""
    try:
        payload = json.loads(message.body)
        return str(payload.get("id"))
    except (json.JSONDecodeError, UnicodeDecodeError):
        return None


__all__ = ["DEFAULT_DLX", "DEFAULT_MAX_RETRIES", "EventBus", "Handler"]
