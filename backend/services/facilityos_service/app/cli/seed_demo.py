"""Operator-only synthetic fixture. No HTTP endpoint can mint demo identities."""

import argparse
import asyncio
import json
import os
from datetime import timedelta
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat
from shared.auth import issue_access_token
from sqlalchemy.engine import make_url

from app.composition import Services, workspace
from app.config import Settings
from app.domain.policies import ROLE_ACTIONS, Actor
from app.domain.records import Membership, now
from app.infrastructure.persistence.control import ContextGrant
from app.infrastructure.persistence.models import Authority
from app.infrastructure.persistence.repository import SqlRepository


def stable(name):
    return str(uuid5(NAMESPACE_URL, "medapp/facilityos/synthetic-demo/" + name))


async def seed(args):
    settings = Settings()
    if settings.env.lower() not in {"development", "test"}:
        raise RuntimeError("Synthetic seed is restricted to development/test")
    authority_id = "synthetic-demo-clinic"
    urls = [settings.database_url, settings.tenant_databases[authority_id]]
    if any("fos_demo_" not in (make_url(url).database or "") for url in urls):
        raise RuntimeError("Seed requires explicitly named fos_demo_* databases")
    if not settings.jwt_secret.get_secret_value():
        raise RuntimeError("Configure a development-only signing secret")
    key_path = Path(args.key_file).resolve()
    if key_path.exists():
        raise RuntimeError("Refusing to overwrite an existing signing key")
    key_path.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(key_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as output:
        output.write(
            Ed25519PrivateKey.generate().private_bytes(
                Encoding.PEM, PrivateFormat.PKCS8, NoEncryption()
            )
        )
    settings.signing_private_key_file = str(key_path)
    settings.signing_key_id = "synthetic-demo-key"
    settings.signing_approval_reference = "SYNTHETIC-TRAINING-ONLY-NO-CLINICAL-APPROVAL"
    services = Services(settings)
    facility_id = stable("facility")
    members, actors, tokens = {}, {}, {}
    try:
        async with services.tenants.lease(authority_id) as sessions:
            async with sessions.begin() as session:
                if await session.get(Authority, authority_id):
                    raise RuntimeError(
                        "Demo authority already exists; use a fresh demo database instead of deleting clinical evidence"
                    )
                session.add(Authority(id=authority_id, epoch=1, active=True))
                repository = SqlRepository(session)
                from app.application.bootstrap import initial_configuration

                await initial_configuration(
                    repository,
                    facility_id,
                    display_name="Demo Outpatient Clinic",
                    organization_name="Synthetic demonstration",
                    country="GH",
                    timezone="Africa/Accra",
                    registration_reference="SYNTHETIC",
                )
                from app.domain.administration import Service

                unit = (await repository.find("unit", facility_id=facility_id))[0]
                await repository.save(
                    Service(
                        facility_id=facility_id,
                        code="laboratory",
                        display_name="Laboratory",
                        unit_id=unit.id,
                    ),
                    new=True,
                )
                for name in (
                    "registrar",
                    "nurse",
                    "clinician",
                    "cover",
                    "administrator",
                    "credential_reviewer",
                    "lab_technician",
                ):
                    role = "clinician" if name == "cover" else name
                    member = Membership(
                        id=stable(name + "/membership"),
                        facility_id=facility_id,
                        subject=stable(name + "/account"),
                        display_name="Demo " + name.replace("_", " "),
                        role=role,
                        service="laboratory" if role == "lab_technician" else "outpatient",
                        practitioner_id=stable(name + "/practitioner"),
                        credential_reference="SYNTHETIC-NOT-A-LICENSE",
                        credential_version="demo-v1",
                        eligible_until=now() + timedelta(hours=8),
                        privileges=sorted(ROLE_ACTIONS[role]),
                    )
                    await repository.save(member, new=True)
                    members[name] = member
                    actors[name] = Actor(member.subject, member.id, facility_id, authority_id, 1)
                    token = issue_access_token(
                        subject=member.subject,
                        role="patient",
                        secret=settings.jwt_secret.get_secret_value(),
                        ttl_minutes=120,
                        session_id="synthetic-demo-" + name,
                        audience=settings.jwt_audience,
                        issuer=settings.jwt_issuer,
                    )
                    tokens[name] = {
                        "access_token": token,
                        "expires_at": int((now() + timedelta(hours=2)).timestamp() * 1000),
                    }
            async with services.control_sessions.begin() as session:
                for name, member in members.items():
                    session.add(
                        ContextGrant(
                            id=stable(name + "/grant"),
                            subject=member.subject,
                            authority_id=authority_id,
                            epoch=1,
                            facility_id=facility_id,
                            membership_id=member.id,
                            label="Demo Outpatient Clinic",
                            active=True,
                        )
                    )
            app = workspace(sessions, services.signer)
            from app.application.commands import Command

            async def command(role, action, payload=None, target=None, version=None):
                return (
                    await app.commands.execute(
                        actors[role],
                        Command(
                            action,
                            "seed-"
                            + action
                            + "-"
                            + (
                                target
                                or (payload or {}).get("mrn")
                                or (payload or {}).get("patient_id", "")
                            ),
                            payload or {},
                            target,
                            version,
                        ),
                    )
                )["resource"]

            phone = [{"system": "phone", "value": "0200000001"}]
            patient = await command(
                "registrar",
                "patient.register",
                {
                    "mrn": "DEMO-0001",
                    "display_name": "Ama Demo",
                    "date_of_birth": "1990-01-01",
                    "sex": "female",
                    "identifiers": phone,
                },
            )
            visit = await command(
                "registrar",
                "visit.create",
                {
                    "patient_id": patient["id"],
                    "service": "outpatient",
                    "reason": "Synthetic training record.",
                },
            )
            await command(
                "registrar",
                "visit.assign",
                {"receiver_id": members["clinician"].id},
                visit["id"],
                1,
            )
            encounter = await command("clinician", "encounter.start", target=visit["id"], version=2)
            await command(
                "clinician",
                "note.edit",
                {"content": "Synthetic training record."},
                encounter["id"],
                1,
            )
            for concept, value, unit in (
                ("temperature", "36.8", "Cel"),
                ("heart_rate", "72", "/min"),
            ):
                await app.commands.execute(
                    actors["nurse"],
                    Command(
                        "observation.record",
                        "seed-" + concept,
                        {"concept": concept, "value": value, "unit": unit, "effective_at": now()},
                        visit["id"],
                        2,
                    ),
                )
            # Waiting arrivals for the queue: one untriaged, one already assessed.
            triage = {
                "chief_complaint": "Synthetic complaint for training only",
                "duration": "Unknown",
                "consciousness": "alert",
                "acuity_reason": "",
                "pain_score": None,
                "red_flags": "",
                "population_note": "",
            }
            for mrn, name, acuity in (
                ("DEMO-0002", "Kojo Demo", None),
                ("DEMO-0003", "Esi Demo", "very_urgent"),
            ):
                waiting = await command(
                    "registrar", "patient.register", {"mrn": mrn, "display_name": name}
                )
                arrival = await command(
                    "registrar",
                    "visit.create",
                    {
                        "patient_id": waiting["id"],
                        "service": "outpatient",
                        "reason": "Synthetic training arrival.",
                    },
                )
                if acuity:
                    await command(
                        "nurse", "triage.record", {**triage, "acuity": acuity}, arrival["id"], 1
                    )
            # A similar registration stays flagged until registration staff decide it.
            await command(
                "registrar",
                "patient.register",
                {
                    "mrn": "DEMO-0004",
                    "display_name": "Demo Ama",
                    "identifiers": phone,
                    "acknowledged_candidates": [patient["id"]],
                    "duplicate_review_reason": "Synthetic possible duplicate for training",
                },
            )
            # Deliberately fictitious reports demonstrate provenance, not clinical advice.
            for kind, role, fields in (
                (
                    "allergy",
                    "nurse",
                    {
                        "status": "active",
                        "reaction": "Synthetic reported reaction",
                        "severity": "unknown",
                    },
                ),
                (
                    "medication",
                    "nurse",
                    {
                        "status": "unknown",
                        "dose": "Unknown",
                        "route": "Unknown",
                        "frequency": "Unknown",
                    },
                ),
                (
                    "history",
                    "nurse",
                    {
                        "status": "active",
                        "category": "medical",
                        "detail": "Synthetic history for training only",
                    },
                ),
                ("condition", "clinician", {"status": "active", "classification": "problem"}),
            ):
                await command(
                    role,
                    kind + ".record",
                    {
                        "label": "Training " + kind,
                        "certainty": "unconfirmed",
                        "source": "patient",
                        "source_detail": "Synthetic interview; not a real clinical record",
                        "effective_at": now(),
                        **fields,
                    },
                    visit["id"],
                    2,
                )
            # An overdue synthetic follow-up appears in the service inbox without the worker.
            await command(
                "clinician",
                "task.create",
                {
                    "title": "Synthetic overdue follow-up for training",
                    "due_at": now() - timedelta(minutes=5),
                    "required": True,
                },
                visit["id"],
                2,
            )
            # One laboratory order awaiting its specimen, for the nurse and the laboratory.
            await command(
                "clinician",
                "order.create",
                {
                    "category": "laboratory",
                    "test_name": "Synthetic training test",
                    "priority": "routine",
                    "clinical_note": "Synthetic; not a clinical request",
                    "specimen_type": "Synthetic specimen",
                    "performing_service": "laboratory",
                    "encounter_id": None,
                    "code_system": None,
                    "code": None,
                    "code_version": None,
                },
                visit["id"],
                2,
            )
            await command("nurse", "triage.record", {**triage, "acuity": "routine"}, visit["id"], 2)
            clinic = (
                await app.commands.execute(
                    actors["registrar"],
                    Command(
                        "session.create",
                        "seed-session",
                        {
                            "service": "outpatient",
                            "starts_at": now() + timedelta(hours=1),
                            "ends_at": now() + timedelta(hours=5),
                            "capacity": 4,
                            "clinician_id": None,
                            "note": "Synthetic training clinic",
                        },
                    ),
                )
            )["resource"]
            await app.commands.execute(
                actors["registrar"],
                Command(
                    "appointment.book",
                    "seed-appointment",
                    {
                        "patient_id": patient["id"],
                        "session_id": clinic["id"],
                        "reason": "Synthetic training appointment",
                    },
                ),
            )
            from app.infrastructure.escalation_timers import escalate_overdue

            await escalate_overdue(sessions, authority_id)
        path = Path(args.web_env).resolve()
        if path.exists():
            raise RuntimeError("Refusing to overwrite a web environment file")
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as output:
            output.write(
                "FACILITYOS_WEB_ORIGIN=http://127.0.0.1:3005\nFACILITYOS_WEB_API_URL=http://127.0.0.1:8021\n"
            )
            output.write(
                "FACILITYOS_WEB_DEMO_ACTORS='" + json.dumps(tokens, separators=(",", ":")) + "'\n"
            )
        print(
            "Synthetic records created. Web credentials saved to the private env file; no tokens printed."
        )
        print(
            "Set FACILITYOS_SIGNING_PRIVATE_KEY_FILE to the generated key file, FACILITYOS_SIGNING_KEY_ID=synthetic-demo-key,"
        )
        print(
            "and FACILITYOS_SIGNING_APPROVAL_REFERENCE=SYNTHETIC-TRAINING-ONLY-NO-CLINICAL-APPROVAL for the isolated demo API."
        )
    finally:
        await services.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--key-file", required=True)
    parser.add_argument("--web-env", required=True)
    asyncio.run(seed(parser.parse_args()))
