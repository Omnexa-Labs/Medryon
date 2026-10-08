from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine


def create_engine_and_sessionmaker(dsn: str, *, echo: bool = False):
    engine = create_async_engine(dsn, echo=echo, pool_pre_ping=True, pool_size=10)
    sessionmaker = async_sessionmaker(engine, expire_on_commit=False)
    return engine, sessionmaker


@asynccontextmanager
async def get_session(sessionmaker: async_sessionmaker) -> AsyncIterator[AsyncSession]:
    async with sessionmaker() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


def make_get_db(
    session_factory: async_sessionmaker[AsyncSession],
) -> Callable[[], AsyncIterator[AsyncSession]]:
    """Build the per-request DB session dependency every service copy-pastes.

    Commit after the route returns without raising; roll back on any
    exception (including `HTTPException`) and re-raise. In `deps.py`:

        from shared.db import make_get_db
        from .db import SessionLocal

        get_db = make_get_db(SessionLocal)
        DbSession = Depends(get_db, scope="function")

    Tests override `get_db` exactly as before — the returned function is a
    distinct object per call, so `app.dependency_overrides[get_db]` works.
    Function scope is required: commit after producing the response body but
    before sending success to the client. Request scope commits after sending
    the response, so an immediate read can miss the acknowledged write and a
    failed commit can occur after success has already been reported. Any
    event that must only be visible post-commit belongs in the outbox
    (`shared.events.write_outbox_event`), not in the route.
    """

    async def get_db() -> AsyncIterator[AsyncSession]:
        async with session_factory() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    return get_db
