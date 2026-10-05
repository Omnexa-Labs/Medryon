import asyncio
import json
import os
from dataclasses import asdict
from pathlib import Path
from uuid import uuid4

import pytest
from app.composition import workspace
from app.infrastructure.persistence.models import Audit, Authority, Receipt, SignedNoteRow
from app.infrastructure.persistence.repository import SqlRepository
from sqlalchemy import MetaData, Table, text, update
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
        engines = [create_async_engine(u) for u in urls]
        legacy_id = str(uuid4())
        legacy_facility = str(uuid4())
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
                "fos_tenant_0001" if branch == "tenant" else branch + "@head",
                cwd=root,
                env=env,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            _stdout, stderr = await process.communicate()
            assert process.returncode == 0, stderr.decode()
            if branch == "tenant":
                # Exercise a populated v1 database, preserving the old membership.
                async with engines[1].begin() as conn:
                    table = await conn.run_sync(
                        lambda sync: Table("fos_membership", MetaData(), autoload_with=sync)
                    )
                    values = {
                        k: v for k, v in asdict(h.members["clinician"]).items() if k in table.c
                    }
                    old_privileges = sorted(
                        set(values["privileges"])
                        - {
                            "allergy.record",
                            "medication.record",
                            "history.record",
                            "condition.record",
                            "chart.review",
                        }
                    )
                    values.update(
                        id=legacy_id,
                        facility_id=legacy_facility,
                        active=False,
                        privileges=old_privileges,
                    )
                    await conn.execute(table.insert().values(**values))
                process = await asyncio.create_subprocess_exec(
                    os.sys.executable,
                    "-m",
                    "alembic",
                    *selector,
                    "upgrade",
                    "fos_tenant_0002",
                    cwd=root,
                    env=env,
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.PIPE,
                )
                _, stderr = await process.communicate()
                assert process.returncode == 0, stderr.decode()
                async with engines[1].connect() as conn:
                    assert (
                        await conn.scalar(text("SELECT version_num FROM alembic_version"))
                        == "fos_tenant_0002"
                    )
                    assert (
                        await conn.scalar(
                            text("SELECT status FROM fos_membership WHERE id=:id"),
                            {"id": legacy_id},
                        )
                        == "suspended"
                    )
                    assert (
                        await conn.scalar(
                            text("SELECT display_name FROM fos_facility WHERE id=:id"),
                            {"id": legacy_facility},
                        )
                        == "Imported facility"
                    )
                    assert (
                        await conn.scalar(
                            text("SELECT code FROM fos_service WHERE facility_id=:id"),
                            {"id": legacy_facility},
                        )
                        == "outpatient"
                    )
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
            from app.application.bootstrap import initial_configuration

            await initial_configuration(
                repo,
                h.members["clinician"].facility_id,
                display_name="Synthetic",
                organization_name="Training",
                country="GH",
                timezone="Africa/Accra",
                registration_reference="SYNTHETIC",
            )
            for member in h.members.values():
                await repo.save(member, new=True)
            from app.domain.administration import CredentialReview

            await repo.save(
                CredentialReview(
                    facility_id=h.members["clinician"].facility_id,
                    membership_id=h.members["clinician"].id,
                    reviewer_id=h.members["credential_reviewer"].id,
                    evidence_reference="synthetic",
                    decision="rejected",
                    reason="Synthetic evidence",
                    assertion_hash="0" * 64,
                    issuer="synthetic",
                    sequence=1,
                ),
                new=True,
            )
        # Reuse the actual manual journey against the migrated schema.
        original = h.workspace
        h.workspace = workspace(sessions, original.signing.signer)
        from test_clinical_journey import intent, journey, sign

        try:
            patient, visit, _, _, draft = await journey(h)
            signed = (await sign(h, await intent(h, draft)))["resource"]
            # Upgrade populated v2: old signed evidence and approved privileges survive.
            before = {m.id: m.privileges for m in h.members.values()}
            process = await asyncio.create_subprocess_exec(
                os.sys.executable,
                "-m",
                "alembic",
                "-x",
                "store=tenant",
                "-x",
                "authority=synthetic-authority",
                "upgrade",
                "tenant@head",
                cwd=root,
                env=env,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            _, stderr = await process.communicate()
            assert process.returncode == 0, stderr.decode()
            async with sessions() as session:
                assert (
                    await session.scalar(text("SELECT version_num FROM alembic_version"))
                    == "fos_tenant_0003"
                )
                assert (await session.get(SignedNoteRow, signed["id"])).content == draft["content"]
                from app.infrastructure.persistence.models import MembershipRow

                assert (await session.get(MembershipRow, legacy_id)).privileges == old_privileges
                for member_id, privileges in before.items():
                    assert (await session.get(MembershipRow, member_id)).privileges == privileges
            from test_structured_chart import record, review

            for kind in ("allergy", "medication", "history", "condition"):
                await record(h, visit, kind)
            section = (await h.workspace.queries.chart(h.actors["clinician"], patient["id"]))[
                "structured"
            ]["allergy"]
            await review(h, visit, "allergy", section["facts_hash"])

        finally:
            h.workspace = original
        from app.infrastructure.persistence.administration_models import CredentialReviewRow
        from app.infrastructure.persistence.chart_models import CHART_MODELS

        for model in CHART_MODELS.values():
            for sql in [
                f"UPDATE {model.__tablename__} SET source_detail='tamper'",
                f"DELETE FROM {model.__tablename__}",
                f"TRUNCATE {model.__tablename__}",
            ]:
                with pytest.raises(DBAPIError, match="immutable facility clinical evidence"):
                    async with sessions.begin() as session:
                        await session.execute(text(sql))
        for model, values in [
            (CredentialReviewRow, {"decision": "tamper"}),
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
        bootstrap_facility, bootstrap_admin = str(uuid4()), str(uuid4())
        for _ in range(2):
            process = await asyncio.create_subprocess_exec(
                os.sys.executable,
                "-m",
                "app.cli.bootstrap",
                "--authority",
                "synthetic-authority",
                "--facility",
                bootstrap_facility,
                "--admin-subject",
                bootstrap_admin,
                "--admin-name",
                "Synthetic admin",
                "--name",
                "Synthetic bootstrapped clinic",
                "--organization",
                "Synthetic organization",
                "--country",
                "GH",
                "--timezone",
                "Africa/Accra",
                "--registration-reference",
                "SYNTHETIC",
                "--operator",
                "synthetic-test-operator",
                cwd=root,
                env=env,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            _, stderr = await process.communicate()
            assert process.returncode == 0, stderr.decode()
        async with engines[1].connect() as conn:
            assert (
                await conn.scalar(
                    text("SELECT count(*) FROM fos_membership WHERE facility_id=:id"),
                    {"id": bootstrap_facility},
                )
                == 1
            )
            assert (
                await conn.scalar(
                    text(
                        "SELECT count(*) FROM fos_audit WHERE facility_id=:id AND action='facility.bootstrap'"
                    ),
                    {"id": bootstrap_facility},
                )
                == 1
            )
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
