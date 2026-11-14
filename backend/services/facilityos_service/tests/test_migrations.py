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
    url = os.getenv("FACILITYOS_TEST_DATABASE_URL", os.getenv("TEST_DATABASE_URL"))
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
                == "fos_control_0003"
            )
            # fos_control_0003: the control store's erasure fences.
            assert await conn.scalar(text("SELECT to_regclass('erasure_fences')")) is not None
        tenant = ["-x", "store=tenant", "-x", "authority=synthetic-authority"]

        async def upgrade(target):
            process = await asyncio.create_subprocess_exec(
                os.sys.executable,
                "-m",
                "alembic",
                *tenant,
                "upgrade",
                target,
                cwd=root,
                env=env,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            _, stderr = await process.communicate()
            assert process.returncode == 0, stderr.decode()

        await upgrade("fos_tenant_0003")

        async def insert(conn, record):
            # Rows are written with the columns of the schema under test, not current models.
            table = await conn.run_sync(
                lambda sync: Table("fos_" + record.kind, MetaData(), autoload_with=sync)
            )
            for later in ("name_key", "queue_priority", "waiting_limits", "queue_capacity"):
                assert later not in table.c
            await conn.execute(
                table.insert().values(**{k: v for k, v in asdict(record).items() if k in table.c})
            )

        from app.domain.administration import Facility, Service, Unit

        facility_id = h.members["clinician"].facility_id
        unit = Unit(facility_id=facility_id, code="general", display_name="General unit")
        async with engines[1].begin() as conn:
            for record in (
                Facility(
                    id=facility_id,
                    facility_id=facility_id,
                    display_name="Synthetic",
                    organization_name="Training",
                    country="GH",
                    timezone="Africa/Accra",
                    registration_reference="SYNTHETIC",
                ),
                unit,
                Service(
                    facility_id=facility_id,
                    code="outpatient",
                    display_name="Outpatient",
                    unit_id=unit.id,
                ),
                Service(
                    facility_id=facility_id,
                    code="laboratory",
                    display_name="Laboratory",
                    unit_id=unit.id,
                ),
            ):
                await insert(conn, record)
        sessions = async_sessionmaker(engines[1], expire_on_commit=False)
        async with sessions.begin() as session:
            session.add(Authority(id="synthetic-authority", epoch=1, active=True))
            repo = SqlRepository(session)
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
        # Populate v3 with the columns that existed then; current code needs the new head.
        from app.domain.records import (
            Draft,
            Encounter,
            Patient,
            Scope,
            SignedNote,
            SignIntent,
            Visit,
        )
        from app.domain.records import now as current_time

        facility, author = h.members["clinician"].facility_id, h.members["clinician"].id
        old_patient = Patient(facility_id=facility, mrn="LEGACY-1", display_name="Mensah-Osei, Áma")
        context = dict(facility_id=facility, patient_id=old_patient.id)
        old_visit = Visit(**context, service="outpatient", reason="Legacy", status="active")
        context["visit_id"] = old_visit.id
        old_scope = Scope(**context, service="outpatient", holder_id=author)
        old_encounter = Encounter(
            **context, scope_id=old_scope.id, author_id=author, status="signed"
        )
        old_draft = Draft(
            **context,
            encounter_id=old_encounter.id,
            author_id=author,
            content="Legacy signed documentation",
            status="signed",
        )
        signing = dict(
            signing_key_id="legacy-key",
            signing_scheme="legacy_attestation",
            signing_approval_reference="LEGACY",
        )
        old_intent = SignIntent(
            **context,
            **signing,
            draft_id=old_draft.id,
            author_id=author,
            challenge=str(uuid4()),
            payload_hash="1" * 64,
            draft_version=1,
            chart_revision=1,
            scope_id=old_scope.id,
            scope_version=1,
            membership_version=1,
            expires_at=current_time(),
            status="consumed",
        )
        old_note = SignedNote(
            **context,
            **signing,
            encounter_id=old_encounter.id,
            draft_id=old_draft.id,
            intent_id=old_intent.id,
            author_id=author,
            content=old_draft.content,
            payload_hash=old_intent.payload_hash,
            signature="legacy",
        )
        async with engines[1].begin() as conn:
            for record in (
                old_patient,
                old_visit,
                old_scope,
                old_encounter,
                old_draft,
                old_intent,
                old_note,
            ):
                await insert(conn, record)
        before = {m.id: m.privileges for m in h.members.values()}
        await upgrade("tenant@head")
        async with sessions() as session:
            assert (
                await session.scalar(text("SELECT version_num FROM alembic_version"))
                == "fos_tenant_0013"
            )
            # fos_tenant_0013: each clinical store's erasure fences.
            assert await session.scalar(text("SELECT to_regclass('erasure_fences')")) is not None
            # The upgrade configures no waiting limit and raises nothing by itself.
            assert await session.scalar(text("SELECT count(*) FROM fos_escalation")) == 0
            assert (
                await session.scalar(
                    text("SELECT count(*) FROM fos_service WHERE waiting_limits::text != '{}'")
                )
                == 0
            )
            # Signed evidence, approved privileges and existing registrations survive.
            assert (await session.get(SignedNoteRow, old_note.id)).content == old_draft.content
            from app.infrastructure.persistence.models import MembershipRow, PatientRow, VisitRow

            assert (await session.get(MembershipRow, legacy_id)).privileges == old_privileges
            for member_id, privileges in before.items():
                assert (await session.get(MembershipRow, member_id)).privileges == privileges
            migrated = await session.get(PatientRow, old_patient.id)
            assert (migrated.name_key, migrated.record_status, migrated.sex) == (
                "ama mensah osei",
                "active",
                "unknown",
            )
            visit_row = await session.get(VisitRow, old_visit.id)
            assert (visit_row.arrival_mode, visit_row.acuity, visit_row.queue_priority) == (
                "walk_in",
                None,
                2,
            )
        # Reuse the actual manual journey against the migrated schema.
        original = h.workspace
        h.workspace = workspace(sessions, original.signing.signer)
        from test_clinical_journey import intent, journey, sign

        try:
            # The migrated patient is found as a possible duplicate of a new registration.
            found = await h.workspace.frontdoor.matches(
                h.actors["registrar"], {"display_name": "Ama Mensah Osei"}
            )
            assert [m["patient"]["id"] for m in found["items"]] == [old_patient.id]
            patient, visit, _, _, draft = await journey(h)
            from test_front_door import triage

            await triage(h, visit, version=2)
            visit["version"] = 3
            signed = (await sign(h, await intent(h, draft)))["resource"]
            from test_structured_chart import payload

            for kind in ("allergy", "medication", "history", "condition"):
                await h.command(
                    "clinician", kind + ".record", payload(kind), visit["id"], visit["version"]
                )
            section = (await h.workspace.queries.chart(h.actors["clinician"], patient["id"]))[
                "structured"
            ]["allergy"]
            await h.command(
                "clinician",
                "chart.review",
                dict(
                    section="allergy",
                    facts_hash=section["facts_hash"],
                    decision="reviewed",
                    source="patient",
                    source_detail="Reviewed with patient",
                ),
                visit["id"],
                visit["version"],
            )

            # Timers and the service inbox work on the migrated schema.
            from datetime import timedelta

            from app.infrastructure.escalation_timers import escalate_overdue

            await h.command(
                "clinician",
                "task.create",
                {"title": "Overdue", "due_at": current_time() - timedelta(minutes=1)},
                visit["id"],
                visit["version"],
            )
            assert await escalate_overdue(sessions, "synthetic-authority") == 1
            inbox = await h.workspace.escalation.inbox(h.actors["cover"], after=None, limit=5)
            assert inbox["items"][0]["subject_kind"] == "task_overdue"
            # Appointments, account links, notifications and the laboratory loop on the
            # migrated schema.
            from test_orders_laboratory import verified
            from test_scheduling import book, session

            clinic = await session(h)
            assert (await book(h, patient, clinic))["status"] == "booked"
            current = (await h.workspace.queries.chart(h.actors["clinician"], patient["id"]))[
                "patient"
            ]
            link = await h.command(
                "registrar", "link.request", target=patient["id"], version=current["version"]
            )
            assert len(link["link_code"]) == 10
            _order, lab_result = await verified(h, visit, "critical", visit["version"])
            assert lab_result["critical"] is True
            notices = await h.workspace.notifications.mine(
                h.actors["cover"], unread=True, after=None, limit=10
            )
            assert "critical_result" in [n["category"] for n in notices["items"]]
        finally:
            h.workspace = original
        from app.infrastructure.persistence.administration_models import CredentialReviewRow
        from app.infrastructure.persistence.chart_models import CHART_MODELS
        from app.infrastructure.persistence.frontdoor_models import TriageRow

        for model in (*CHART_MODELS.values(), TriageRow):
            for sql in [
                f"UPDATE {model.__tablename__} SET performer_name='tamper'",
                f"DELETE FROM {model.__tablename__}",
                f"TRUNCATE {model.__tablename__}",
            ]:
                with pytest.raises(DBAPIError, match="immutable facility clinical evidence"):
                    async with sessions.begin() as session:
                        await session.execute(text(sql))
        for sql in [
            "DELETE FROM fos_lab_result",
            "UPDATE fos_lab_result SET comment='tamper'",
            "TRUNCATE fos_lab_result CASCADE",
            "TRUNCATE fos_visit_route",
            "TRUNCATE fos_demographic_change",
            "TRUNCATE fos_issued_prescription",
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
