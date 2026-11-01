from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from shared.auth import check_jwt_secret_at_boot, make_principal_dependency
from shared.observability import (
    add_metrics,
    add_readiness_route,
    add_request_id_middleware,
    configure_logging,
    instrument_app,
)
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.api.administration_routes import router as administration_router
from app.api.chart_routes import router as chart_router
from app.api.erasure_routes import router as erasure_router
from app.api.escalation_routes import router as escalation_router
from app.api.frontdoor_routes import router as frontdoor_router
from app.api.link_routes import router as link_router
from app.api.order_routes import router as order_router
from app.api.prescribing_routes import router as prescribing_router
from app.api.routes import router
from app.api.scheduling_routes import router as scheduling_router
from app.composition import Services
from app.config import Settings
from app.domain.errors import RuleViolation


def create_app(settings: Settings | None = None, services=None) -> FastAPI:
    settings = settings or Settings()
    check_jwt_secret_at_boot(
        settings.jwt_secret.get_secret_value(), env=settings.env, service=settings.service_name
    )
    services = services or Services(settings)

    @asynccontextmanager
    async def lifespan(app):
        configure_logging(settings.log_level)
        try:
            yield
        finally:
            await services.close()

    app = FastAPI(title="MedAPP FacilityOS", version="0.1.0", lifespan=lifespan)
    app.state.services = services
    app.state.principal_dependency = make_principal_dependency(
        secret=settings.jwt_secret.get_secret_value(),
        audience=settings.jwt_audience,
        issuer=settings.jwt_issuer,
    )
    # Internal routes (account deletion) also admit platform service tokens.
    app.state.service_principal_dependency = make_principal_dependency(
        secret=settings.jwt_secret.get_secret_value(),
        audience=settings.jwt_audience,
        issuer=settings.jwt_issuer,
        allow_service=True,
    )
    # Deletion receipts are signed with the platform secret (shared.erasure).
    app.state.receipt_secret = settings.jwt_secret.get_secret_value()
    app.include_router(router)
    app.include_router(administration_router)
    app.include_router(chart_router)
    app.include_router(frontdoor_router)
    app.include_router(escalation_router)
    app.include_router(link_router)
    app.include_router(scheduling_router)
    app.include_router(order_router)
    app.include_router(prescribing_router)
    app.include_router(erasure_router)
    add_request_id_middleware(app)
    add_metrics(app, settings.service_name)
    instrument_app(app, service_name=settings.service_name, otlp_endpoint=settings.otlp_endpoint)

    @app.exception_handler(RuleViolation)
    async def rule_error(request: Request, exc: RuleViolation):
        return JSONResponse(
            status_code=exc.status,
            content={"error": {"code": exc.code}},
            headers={"Cache-Control": "no-store"},
        )

    @app.exception_handler(IntegrityError)
    async def integrity_error(request: Request, exc: IntegrityError):
        # SQL errors can contain chart values and credential details; never echo them.
        return JSONResponse(
            status_code=409,
            content={"error": {"code": "record_integrity_conflict"}},
            headers={"Cache-Control": "no-store"},
        )

    @app.middleware("http")
    async def private_response(request, call_next):
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response

    async def database_ready():
        async with services.control_sessions() as session:
            version = await session.scalar(text("SELECT version_num FROM alembic_version"))
            if version != "fos_control_0003":
                return False
        for authority_id in settings.tenant_databases:
            async with services.tenants.lease(authority_id) as sessions, sessions() as session:
                version = await session.scalar(text("SELECT version_num FROM alembic_version"))
                if version != "fos_tenant_0013":
                    return False
        return True

    add_readiness_route(app, checks={"database": database_ready})

    @app.get("/workerz")
    async def workerz():
        """For monitoring: 503 when any clinical authority's timers have stopped."""
        from app.application.escalation import timers
        from app.infrastructure.persistence.uow import SqlUnitOfWork

        for authority_id in services.authorities:
            async with (
                services.tenants.lease(authority_id) as sessions,
                SqlUnitOfWork(sessions) as uow,
            ):
                if not (await timers(uow))["running"]:
                    return JSONResponse(status_code=503, content={"status": "stale"})
        return {"status": "ok"}

    @app.get("/healthz")
    async def healthz():
        return {"status": "ok", "service": settings.service_name}

    return app


app = create_app()
