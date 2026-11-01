import asyncio
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass

from shared.erasure import enable_erasure_guard
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.domain.errors import RuleViolation, require


@dataclass
class Pool:
    engine: object
    sessions: async_sessionmaker
    last_used: float
    users: int = 0


class TenantPools:
    """Only operator-configured routes; leased, bounded and idle-evicted pools."""

    def __init__(self, urls: dict[str, str], maximum: int = 16, idle_seconds: int = 300):
        self.urls = urls
        self.maximum = maximum
        self.idle_seconds = idle_seconds
        self.pools: dict[str, Pool] = {}
        self.lock = asyncio.Lock()

    @asynccontextmanager
    async def lease(self, authority_id: str):
        require(authority_id in self.urls, "required_authority_unavailable", 503)
        async with self.lock:
            at = time.monotonic()
            for id, pool in list(self.pools.items()):
                if pool.users == 0 and at - pool.last_used > self.idle_seconds:
                    await pool.engine.dispose()
                    del self.pools[id]
            if authority_id not in self.pools:
                if len(self.pools) >= self.maximum:
                    unused = [(id, p) for id, p in self.pools.items() if not p.users]
                    if not unused:
                        raise RuleViolation("tenant_pool_busy", 503)
                    id, oldest = min(unused, key=lambda pair: pair[1].last_used)
                    await oldest.engine.dispose()
                    del self.pools[id]
                url = self.urls[authority_id]
                options = (
                    {}
                    if url.startswith("sqlite")
                    else {"pool_size": 3, "max_overflow": 2, "pool_timeout": 10}
                )
                engine = create_async_engine(url, pool_pre_ping=True, **options)
                # Each clinical store refuses erased accounts on its own (shared.erasure).
                enable_erasure_guard(engine)
                self.pools[authority_id] = Pool(
                    engine, async_sessionmaker(engine, expire_on_commit=False), at
                )
            pool = self.pools[authority_id]
            pool.users += 1
        try:
            yield pool.sessions
        finally:
            async with self.lock:
                pool.users -= 1
                pool.last_used = time.monotonic()

    async def close(self):
        for pool in self.pools.values():
            await pool.engine.dispose()
        self.pools.clear()
