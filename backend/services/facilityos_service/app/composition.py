from contextlib import asynccontextmanager
from dataclasses import dataclass

from shared.erasure import enable_erasure_guard
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.application import (
    administration,
    care,
    chart,
    clinical,
    escalation,
    flow,
    frontdoor,
    laboratory,
    links,
    notifications,
    orders,
    prescribing,
    registry,
    scheduling,
)
from app.application.commands import Commands
from app.application.erasure import AccountErasure
from app.application.queries import Queries
from app.application.signing import SigningWorkflow
from app.config import Settings
from app.infrastructure.medication_knowledge import GatewayMedicationKnowledge
from app.infrastructure.persistence.tenants import TenantPools
from app.infrastructure.persistence.uow import SqlUnitOfWork
from app.infrastructure.security.contexts import Contexts
from app.infrastructure.security.eligibility import SignedEligibilityVerifier
from app.infrastructure.security.erasure import SqlControlErasure
from app.infrastructure.security.link_attempts import LinkAttempts
from app.infrastructure.security.signatures import InstitutionalSigner, UnavailableSigner


@dataclass
class Workspace:
    commands: Commands
    queries: Queries
    signing: SigningWorkflow
    administration: administration.AdministrationQueries
    chart: chart.ChartQueries
    frontdoor: frontdoor.FrontDoorQueries
    escalation: escalation.EscalationQueries
    links: links.PatientLinks
    scheduling: scheduling.SchedulingQueries
    notifications: notifications.NotificationQueries
    orders: orders.OrderQueries
    laboratory: laboratory.LaboratoryQueries


def workspace(sessions, signer, eligibility=None, knowledge=None) -> Workspace:
    def factory():
        return SqlUnitOfWork(sessions)

    commands = Commands(factory)
    administration.install(commands, eligibility or SignedEligibilityVerifier())
    registry.install(commands)
    flow.install(commands)
    care.install(commands)
    clinical.install(commands, signer)
    chart.install(commands)
    frontdoor.install(commands)
    escalation.install(commands)
    links.install(commands)
    scheduling.install(commands)
    notifications.install(commands)
    orders.install(commands)
    laboratory.install(commands)
    prescribing.install(commands, signer, knowledge)
    queries = Queries(factory)
    return Workspace(
        commands,
        queries,
        SigningWorkflow(commands, queries, signer),
        administration.AdministrationQueries(factory),
        chart.ChartQueries(queries),
        frontdoor.FrontDoorQueries(queries),
        escalation.EscalationQueries(queries),
        links.PatientLinks(factory),
        scheduling.SchedulingQueries(queries),
        notifications.NotificationQueries(queries),
        orders.OrderQueries(queries),
        laboratory.LaboratoryQueries(queries),
    )


def account_erasure(services) -> AccountErasure:
    """Account erasure over the control store and every configured clinical store."""

    @asynccontextmanager
    async def store(authority_id):
        async with services.tenants.lease(authority_id) as sessions, SqlUnitOfWork(sessions) as uow:
            yield uow

    return AccountErasure(
        SqlControlErasure(services.control_sessions), store, list(services.authorities)
    )


class Services:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.control_engine = create_async_engine(settings.database_url, pool_pre_ping=True)
        # Erased accounts stay erased: an old token gets no facility context again
        # (shared.erasure). Clinical stores are guarded where their pools are made.
        enable_erasure_guard(self.control_engine)
        self.control_sessions = async_sessionmaker(self.control_engine, expire_on_commit=False)
        self.tenants = TenantPools(
            settings.tenant_databases, settings.max_tenant_pools, settings.pool_idle_seconds
        )
        self.authorities = list(settings.tenant_databases)
        self.link_attempts = LinkAttempts(self.control_sessions)
        self.contexts = Contexts(self.control_sessions, self.tenants, settings.tenant_databases)
        self.eligibility = SignedEligibilityVerifier(
            settings.eligibility_public_keys,
            settings.eligibility_issuer,
            settings.eligibility_max_age_seconds,
        )
        # Medicine identity for the prescribing review (MedAPP intelligence gateway).
        self.knowledge = (
            GatewayMedicationKnowledge(
                settings.medical_intelligence_service_url,
                secret=settings.jwt_secret.get_secret_value(),
                audience=settings.jwt_audience,
                issuer=settings.jwt_issuer,
                timeout=settings.medication_identity_timeout_seconds,
            )
            if settings.medical_intelligence_service_url
            else None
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
