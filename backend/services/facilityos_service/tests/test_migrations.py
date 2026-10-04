import asyncio
import json
import os
from pathlib import Path
from uuid import uuid4

import pytest
from app.composition import workspace
from app.infrastructure.persistence.models import Audit, Authority, Receipt, SignedNoteRow
from app.infrastructure.persistence.repository import SqlRepository
from sqlalchemy import text, update
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine


async def test_actual_postgres_migrations_separate_stores_and_freeze_evidence(
    harness, postgres_only
):
    """Run the shipped Alembic branches on real separate DBs, not create_all fixtures."""
    h = harness
    url = os.getenv("MEDAPP_TEST_DATABASE_URL", os.getenv("TEST_DATABASE_URL"))
    admin = create_async_engine(url, isolation_level="AUTOCOMMIT")
    names = ["fos_migration_" + uuid4().hex for _ in range(2)]
    engines = []
    async with admin.connect() as conn:
        for name in names:
            await conn.execute(text(f'CREATE DATABASE "{name}"'))
    try:
        urls = [
            make_url(url).set(database=name).render_as_string(hide_password=False) for name in names
        ]
        env = {
            **os.environ,
            "ENV": "test",
            "FACILITYOS_DATABASE_URL": urls[0],
            "FACILITYOS_TENANT_DATABASES": json.dumps({"synthetic-authority": urls[1]}),
        }
        root = Path(__file__).parents[1]
        for selector, branch in [
            (["-x", "store=control"], "control"),
            (["-x", "store=tenant", "-x", "authority=synthetic-authority"], "tenant"),
        ]:
            process = await asyncio.create_subprocess_exec(
                os.sys.executable,
                "-m",
                "alembic",
                *selector,
                "upgrade",
                branch + "@head",
                cwd=root,
                env=env,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            _stdout, stderr = await process.communicate()
            assert process.returncode == 0, stderr.decode()
        engines = [create_async_engine(u) for u in urls]
        async with engines[0].connect() as conn:
            assert await conn.scalar(text("SELECT to_regclass('fos_patient')")) is None
            assert (
                await conn.scalar(text("SELECT version_num FROM alembic_version"))
                == "fos_control_0001"
            )
        sessions = async_sessionmaker(engines[1], expire_on_commit=False)
        async with sessions.begin() as session:
            session.add(Authority(id="synthetic-authority", epoch=1, active=True))
            repo = SqlRepository(session)
            for member in h.members.values():
                await repo.save(member, new=True)
        # Reuse the actual manual journey against the migrated schema.
        original = h.workspace
        h.workspace = workspace(sessions, original.signing.signer)
        from test_clinical_journey import intent, journey, sign

        try:
            _, _, _, _, draft = await journey(h)
            signed = (await sign(h, await intent(h, draft)))["resource"]
        finally:
            h.workspace = original
        for model, values in [
            (SignedNoteRow, {"content": "tamper"}),
            (Audit, {"action": "tamper"}),
            (Receipt, {"key": "tamper"}),
        ]:
            with pytest.raises(DBAPIError, match="immutable facility clinical evidence"):
                async with sessions.begin() as session:
                    await session.execute(update(model).values(**values))
        async with sessions() as session:
            assert (
                await session.get(SignedNoteRow, signed["id"])
            ).content == "Synthetic reviewed documentation"
        with pytest.raises(DBAPIError, match="immutable facility clinical evidence"):
            async with sessions.begin() as session:
                await session.execute(text("TRUNCATE fos_audit"))
        process = await asyncio.create_subprocess_exec(
            os.sys.executable,
            "-m",
            "alembic",
            "-x",
            "store=control",
            "upgrade",
            "tenant@head",
            cwd=root,
            env=env,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        _, stderr = await process.communicate()
        assert process.returncode != 0 and b"explicit store=tenant" in stderr
    finally:
        for engine in engines:
            await engine.dispose()
        async with admin.connect() as conn:
            for name in names:
                await conn.execute(text(f'DROP DATABASE "{name}" WITH (FORCE)'))
        await admin.dispose()
