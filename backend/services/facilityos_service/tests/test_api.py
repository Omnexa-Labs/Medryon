from datetime import timedelta

from app.domain.records import now
from app.infrastructure.persistence.control import FacilityContext
from sqlalchemy import update


async def test_api_local_walkin_and_headers(harness):
    h = harness
    root = "/v1/facilityos"
    assert (await h.client.get(root + "/patients")).status_code == 401
    response = await h.client.post(
        root + "/patients",
        headers={**h.headers["registrar"], "Idempotency-Key": "walkin"},
        json={"mrn": "API-1", "display_name": "Synthetic API"},
    )
    assert response.status_code == 201, response.text
    assert response.headers["cache-control"] == "no-store"
    patient = response.json()["resource"]
    visit = await h.client.post(
        root + "/visits",
        headers={**h.headers["registrar"], "Idempotency-Key": "visit"},
        json={"patient_id": patient["id"], "service": "outpatient", "reason": "Synthetic"},
    )
    assert visit.status_code == 201
    id = visit.json()["resource"]["id"]
    assign = await h.client.post(
        root + f"/visits/{id}/assign",
        headers={**h.headers["registrar"], "Idempotency-Key": "assign"},
        json={"receiver_id": h.members["clinician"].id},
    )
    assert assign.status_code == 428
    assign = await h.client.post(
        root + f"/visits/{id}/assign",
        headers={**h.headers["registrar"], "Idempotency-Key": "assign", "If-Match": "1"},
        json={"receiver_id": h.members["clinician"].id},
    )
    assert assign.status_code == 200
    outsider = await h.client.get(
        root + f"/patients/{patient['id']}/chart", headers=h.headers["cover"]
    )
    assert outsider.status_code == 404
    forged = await h.client.get(
        root + "/patients",
        headers={
            **h.headers["cover"],
            "X-Facility-Context": h.headers["clinician"]["X-Facility-Context"],
        },
    )
    assert forged.status_code == 403


async def test_api_invalid_unit_extra_fields_and_context_expiry(harness):
    h = harness
    response = await h.client.post(
        "/v1/facilityos/patients",
        headers={**h.headers["registrar"], "Idempotency-Key": "extra"},
        json={"mrn": "X", "display_name": "Synthetic", "role": "doctor"},
    )
    assert response.status_code == 422
    import pytest
    from app.api.schemas import ObservationInput

    with pytest.raises(ValueError, match="Unit does not match"):
        ObservationInput(concept="temperature", value="36.8", unit="kg", effective_at=now())
    async with h.sessions.begin() as session:
        await session.execute(
            update(FacilityContext).values(expires_at=now() - timedelta(seconds=1))
        )
    assert (
        await h.client.get("/v1/facilityos/patients", headers=h.headers["registrar"])
    ).status_code == 403


async def test_context_requires_a_platform_session_identity(harness):
    from conftest import SECRET
    from shared.auth import issue_access_token

    h = harness
    token = issue_access_token(
        subject=h.members["clinician"].subject, role="patient", secret=SECRET
    )
    headers = {"Authorization": "Bearer " + token}
    grants = (await h.client.get("/v1/facilityos/contexts", headers=headers)).json()["items"]
    response = await h.client.post(
        "/v1/facilityos/contexts", headers=headers, json={"grant_id": grants[0]["id"]}
    )
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "facility_session_required"
