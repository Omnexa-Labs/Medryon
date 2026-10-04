import pytest
from app.config import Settings
from app.domain.errors import RuleViolation
from app.infrastructure.persistence.tenants import TenantPools


def test_duplicate_database_routes_and_shared_production_credentials_fail():
    with pytest.raises(ValueError, match="separate tenant database"):
        Settings(
            tenant_databases={
                "one": "postgresql+asyncpg://a:x@localhost/db",
                "two": "postgresql+asyncpg://b:y@localhost/db",
            }
        )
    with pytest.raises(ValueError, match="distinct database credentials"):
        Settings(
            env="production",
            database_url="postgresql+asyncpg://same:x@localhost/control",
            tenant_databases={"one": "postgresql+asyncpg://same:y@localhost/clinical"},
        )


async def test_pool_routing_bounded_and_active_leases_not_evicted(tmp_path):
    pools = TenantPools(
        {name: f"sqlite+aiosqlite:///{tmp_path}/{name}.db" for name in ["one", "two"]}, maximum=1
    )
    async with pools.lease("one"):
        with pytest.raises(RuleViolation, match="tenant_pool_busy"):
            async with pools.lease("two"):
                pass
        with pytest.raises(RuleViolation, match="required_authority_unavailable"):
            async with pools.lease("header-controlled-tenant"):
                pass
        assert pools.pools["one"].users == 1
    async with pools.lease("two"):
        assert list(pools.pools) == ["two"]
    await pools.close()
