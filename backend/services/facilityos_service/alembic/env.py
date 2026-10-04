"""Explicit control/tenant migration selection; never guess a clinical database."""

import asyncio

from alembic import context
from app.config import Settings
from app.infrastructure.persistence.control import ControlBase
from app.infrastructure.persistence.models import Base
from sqlalchemy.ext.asyncio import create_async_engine

config = context.config
arguments = context.get_x_argument(as_dictionary=True)
store = arguments.get("store", "control")
settings = Settings()
if store == "control":
    url = settings.database_url
    metadata = ControlBase.metadata
elif store == "tenant":
    authority = arguments.get("authority")
    if authority not in settings.tenant_databases:
        raise RuntimeError("Pass -x authority=<operator-configured clinical authority>")
    url = settings.tenant_databases[authority]
    metadata = Base.metadata
else:
    raise RuntimeError("store must be control or tenant")


def configure(connection):
    context.configure(connection=connection, target_metadata=metadata)
    with context.begin_transaction():
        context.run_migrations()


async def online():
    engine = create_async_engine(url)
    try:
        async with engine.begin() as connection:
            await connection.run_sync(configure)
    finally:
        await engine.dispose()


if context.is_offline_mode():
    context.configure(url=url, target_metadata=metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    asyncio.run(online())
