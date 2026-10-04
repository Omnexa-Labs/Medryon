import asyncio
import logging

from shared.events import EventBus
from shared.events.schema import DomainEvent
from shared.observability import configure_logging

from app.config import Settings
from app.infrastructure.outbox import publish_one
from app.infrastructure.persistence.tenants import TenantPools


async def run():
    settings = Settings()
    configure_logging(settings.log_level)
    pools = TenantPools(
        settings.tenant_databases, settings.max_tenant_pools, settings.pool_idle_seconds
    )
    bus = EventBus(settings.amqp_url.get_secret_value())

    async def publish(envelope):
        # Persisted event.id is retained across crashes/retries.
        await bus.publish(DomainEvent.model_validate(envelope))

    try:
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
    finally:
        await pools.close()
        await bus.close()


if __name__ == "__main__":
    asyncio.run(run())
