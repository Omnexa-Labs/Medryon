import os
import sys
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import timedelta
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).parents[1]))
# Resolve `shared` from this checkout (like the other services' conftests), not a
# possibly stale installed copy: the suite must test the shared code it ships with.
sys.path.insert(0, str(Path(__file__).parents[3] / "shared"))
from app.application.bootstrap import initial_configuration
from app.composition import workspace
from app.config import Settings
from app.domain.policies import ROLE_ACTIONS, Actor
from app.domain.records import Membership, identifier, now
from app.infrastructure.persistence.control import ContextGrant, ControlBase
from app.infrastructure.persistence.models import Authority, Base
from app.infrastructure.persistence.repository import SqlRepository
from app.infrastructure.security.contexts import Contexts
from app.infrastructure.security.link_attempts import LinkAttempts
from app.main import create_app
from shared.auth import issue_access_token
from shared.erasure import enable_erasure_guard

SECRET = "facilityos_test_only_32_byte_secret_for_auth"


class TestSigner:
    key_id = "synthetic-test-key"
    scheme = "synthetic_test_attestation"
    approval_reference = "SYNTHETIC_TEST_ONLY"

    async def sign(self, payload_hash):
        return "synthetic:" + payload_hash


class TestPools:
    def __init__(self, sessions):
        self.sessions = sessions

    @asynccontextmanager
    async def lease(self, authority_id):
        yield self.sessions

    async def close(self):
        pass


@dataclass
class Harness:
    sessions: object
    workspace: object
    members: dict
    actors: dict
    client: AsyncClient
    headers: dict
    engine: object

    async def command(self, role, action, payload=None, target=None, version=None, key=None):
        from app.application.commands import Command

        cmd = Command(action, key or identifier(), payload or {}, target, version)
        from app.application.signing import SIGNED

        runner = self.workspace.signing if action in SIGNED else self.workspace.commands
        return await runner.execute(self.actors[role], cmd)


@pytest_asyncio.fixture
async def harness(tmp_path):
    url = os.getenv(
        "FACILITYOS_TEST_DATABASE_URL", os.getenv("TEST_DATABASE_URL", "sqlite+aiosqlite://")
    )
    options = {}
    schema = "fos_test_" + uuid4().hex
    if url.startswith("postgres"):
        admin = create_async_engine(url)
        async with admin.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
        options["connect_args"] = {"server_settings": {"search_path": schema}}
    else:
        url = f"sqlite+aiosqlite:///{tmp_path}/tenant.db"
    engine = create_async_engine(url, **options)
    # FacilityOS fences erased accounts (shared.erasure): test it the way it runs.
    enable_erasure_guard(engine)
    if url.startswith("sqlite"):

        @event.listens_for(engine.sync_engine, "connect")
        def foreign_keys(connection, _):
            connection.execute("PRAGMA foreign_keys=ON")

    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.run_sync(ControlBase.metadata.create_all)
    facility = identifier()
    authority = "synthetic-authority"
    members, actors = {}, {}
    async with sessions.begin() as session:
        session.add(Authority(id=authority, epoch=1, active=True))
        repo = SqlRepository(session)
        await initial_configuration(
            repo,
            facility,
            display_name="Synthetic clinic",
            organization_name="Training",
            country="GH",
            timezone="Africa/Accra",
            registration_reference="SYNTHETIC",
        )
        from app.domain.administration import Service

        unit = (await repo.find("unit", facility_id=facility))[0]
        await repo.save(
            Service(
                facility_id=facility, code="laboratory", display_name="Laboratory", unit_id=unit.id
            ),
            new=True,
        )
        for name in [
            "registrar",
            "nurse",
            "clinician",
            "cover",
            "administrator",
            "credential_reviewer",
            "lab_technician",
        ]:
            role = "clinician" if name == "cover" else name
            member = Membership(
                facility_id=facility,
                subject=identifier(),
                role=role,
                service="laboratory" if role == "lab_technician" else "outpatient",
                practitioner_id=identifier(),
                credential_reference="synthetic-credential-not-for-care",
                credential_version="synthetic-v1",
                eligible_until=now() + timedelta(hours=1),
                privileges=sorted(ROLE_ACTIONS[role]),
            )
            await repo.save(member, new=True)
            members[name] = member
            actors[name] = Actor(member.subject, member.id, facility, authority, 1)
            session.add(
                ContextGrant(
                    id=identifier(),
                    subject=member.subject,
                    authority_id=authority,
                    epoch=1,
                    facility_id=facility,
                    membership_id=member.id,
                    label="Synthetic " + name,
                    active=True,
                )
            )
    signer = TestSigner()
    services = SimpleNamespace(
        control_engine=engine,
        control_sessions=sessions,
        contexts=Contexts(sessions),
        tenants=TestPools(sessions),
        authorities=[authority],
        link_attempts=LinkAttempts(sessions),
        signer=signer,
    )
    app = create_app(Settings(jwt_secret=SECRET), services)
    async with AsyncClient(transport=ASGITransport(app), base_url="http://test") as client:
        headers = {}
        for name, member in members.items():
            token = issue_access_token(
                subject=member.subject,
                role="patient",
                secret=SECRET,
                session_id="synthetic-" + name,
            )
            auth = {"Authorization": "Bearer " + token}
            grants = (await client.get("/v1/facilityos/contexts", headers=auth)).json()["items"]
            result = await client.post(
                "/v1/facilityos/contexts", headers=auth, json={"grant_id": grants[0]["id"]}
            )
            assert result.status_code == 200, result.text
            headers[name] = {**auth, "X-Facility-Context": result.json()["handle"]}
        yield Harness(
            sessions, workspace(sessions, signer), members, actors, client, headers, engine
        )
    await engine.dispose()
    if url.startswith("postgres"):
        async with admin.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        await admin.dispose()


@pytest.fixture
def postgres_only(harness):
    if harness.engine.dialect.name != "postgresql":
        pytest.skip("Row locking requires PostgreSQL")
