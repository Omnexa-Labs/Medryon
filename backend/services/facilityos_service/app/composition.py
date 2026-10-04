from dataclasses import dataclass

from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.application import care, clinical, flow, registry
from app.application.commands import Commands
from app.application.queries import Queries
from app.application.signing import SigningWorkflow
from app.config import Settings
from app.infrastructure.persistence.tenants import TenantPools
from app.infrastructure.persistence.uow import SqlUnitOfWork
from app.infrastructure.security.contexts import Contexts
from app.infrastructure.security.signatures import InstitutionalSigner, UnavailableSigner


@dataclass
class Workspace:
    commands: Commands
    queries: Queries
    signing: SigningWorkflow


def workspace(sessions, signer) -> Workspace:
    def factory():
        return SqlUnitOfWork(sessions)

    commands = Commands(factory)
    registry.install(commands)
    flow.install(commands)
    care.install(commands)
    clinical.install(commands, signer)
    queries = Queries(factory)
    return Workspace(commands, queries, SigningWorkflow(commands, queries, signer))


class Services:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.control_engine = create_async_engine(settings.database_url, pool_pre_ping=True)
        self.control_sessions = async_sessionmaker(self.control_engine, expire_on_commit=False)
        self.contexts = Contexts(self.control_sessions)
        self.tenants = TenantPools(
            settings.tenant_databases, settings.max_tenant_pools, settings.pool_idle_seconds
        )
        self.signer = (
            InstitutionalSigner(
                settings.signing_private_key_file,
                settings.signing_key_id,
                settings.signing_approval_reference,
            )
            if settings.signing_private_key_file
            else UnavailableSigner()
        )

    async def close(self):
        await self.control_engine.dispose()
        await self.tenants.close()
