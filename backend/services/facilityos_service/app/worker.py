import asyncio
import logging

from shared.events import EventBus
from shared.events.schema import DomainEvent
from shared.observability import configure_logging, init_process_telemetry

from app.config import Settings
from app.infrastructure.escalation_timers import escalate_overdue, raise_unacknowledged
from app.infrastructure.heartbeat import beat
from app.infrastructure.outbox import publish_one
from app.infrastructure.persistence.tenants import TenantPools
from app.infrastructure.workforce_timers import expire_due_members


async def run(settings: Settings | None = None):
    settings = settings or Settings()
    configure_logging(settings.log_level)
    pools = TenantPools(
        settings.tenant_databases, settings.max_tenant_pools, settings.pool_idle_seconds
    )
    bus = EventBus(settings.amqp_url.get_secret_value())

    async def publish(envelope):
        # Persisted event.id is retained across crashes/retries.
        await bus.publish(DomainEvent.model_validate(envelope))

    async def timers():
        while True:
            for authority in settings.tenant_databases:
                healthy = True
                try:
                    async with pools.lease(authority) as sessions:
                        await expire_due_members(sessions, authority)
                except Exception:
                    healthy = False
                    logging.getLogger(__name__).error("facilityos.workforce_timer_unavailable")
                try:
                    async with pools.lease(authority) as sessions:
                        await escalate_overdue(sessions, authority)
                        await raise_unacknowledged(sessions, authority)
                        # Recorded only after every timer ran for this authority.
                        if healthy:
                            await beat(sessions)
                except Exception:
                    logging.getLogger(__name__).error("facilityos.escalation_timer_unavailable")
            await asyncio.sleep(1)

    async def events():
        while True:
            for authority in settings.tenant_databases:
                try:
                    async with pools.lease(authority) as sessions:
                        for _ in range(100):
                            if not await publish_one(sessions, publish):
                                break
                except Exception:
                    logging.getLogger(__name__).error("facilityos.outbox_authority_unavailable")
            await asyncio.sleep(1)

    try:
        # Duty expiry and escalation must progress even when event delivery waits on a broker.
        async with asyncio.TaskGroup() as group:
            group.create_task(timers())
            group.create_task(events())
    finally:
        await pools.close()
        await bus.close()


def cli() -> None:
    """`python -m app.worker`: telemetry, then the timer and outbox loops."""
    settings = Settings()
    init_process_telemetry(
        settings.service_name, worker="facilityos_worker", otlp_endpoint=settings.otlp_endpoint
    )
    asyncio.run(run(settings))


if __name__ == "__main__":
    cli()
