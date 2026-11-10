"""FacilityOS prescribing review: medicine identity from the MedAPP
intelligence gateway (ADR 0032) through the `MedicationKnowledge` port."""

import json

import httpx
from app.composition import workspace
from app.infrastructure import medication_knowledge
from app.infrastructure.medication_knowledge import GatewayMedicationKnowledge
from shared.auth import decode_token
from test_clinical_journey import journey
from test_prescribing import draft, freeze, item

SECRET = "facilityos-identity-test-secret-0123456789"


def gateway(handler):
    medication_knowledge.transport = httpx.MockTransport(handler)
    return GatewayMedicationKnowledge(
        "http://mil.test", secret=SECRET, audience="medapp.platform", issuer="medapp"
    )


def answer(request: httpx.Request) -> httpx.Response:
    name = json.loads(request.content)["input"]["name"]
    if name == "Metformin 500 mg":
        data = [
            {
                "rxcui": "861007",
                "name": "metformin hydrochloride 500 MG Oral Tablet",
                "ingredients": [{"name": "metformin"}],
            }
        ]
        return httpx.Response(
            200, json={"capability": "normalize_medication", "status": "ok", "data": data}
        )
    return httpx.Response(
        200, json={"capability": "normalize_medication", "status": "no_match", "data": []}
    )


async def test_frozen_review_carries_gateway_identity_and_sends_names_only(harness):
    h = harness
    seen = []

    def handler(request):
        seen.append(request)
        return answer(request)

    h.workspace = workspace(h.sessions, h.workspace.signing.signer, None, gateway(handler))
    try:
        patient, visit, _, _, _ = await journey(h)
        record = await draft(
            h, visit, items=[item(medication="Metformin 500 mg"), item(medication="Zzqx")]
        )
        frozen = await freeze(h, record, 1)
    finally:
        medication_knowledge.transport = None
    identity = frozen["safety"]["medication_identity"]
    assert identity["status"] == "checked"
    assert [m["status"] for m in identity["medicines"]] == ["ok", "no_match"]
    assert identity["medicines"][0]["ingredients"] == ["metformin"]
    assert frozen["safety"]["checks"]["medication_identity"] == "rxnorm_via_medapp_gateway"
    assert (
        frozen["safety"]["checks"]["interactions"] == "unavailable"
    )  # identity is not interaction checking
    for request in seen:
        body = json.loads(request.content)
        assert body == {
            "consumer": "facilityos",
            "input": {"name": body["input"]["name"], "max_candidates": 3},
        }
        for private in (patient["id"], visit["id"], "Synthetic Patient", "TEST-1"):
            assert private not in request.content.decode()
        claims = decode_token(
            request.headers["authorization"].split()[1],
            secret=SECRET,
            audience="medapp.platform",
            issuer="medapp",
        )
        assert claims["svc"] == "facilityos_service"


async def test_gateway_outage_is_unavailable_never_clean():
    knowledge = gateway(lambda request: httpx.Response(503))
    try:
        result = await knowledge.identify(["Metformin 500 mg"])
    finally:
        medication_knowledge.transport = None
    assert result["status"] == "unavailable" and result["reason"] == "gateway_unavailable"
    short = GatewayMedicationKnowledge("http://mil.test", secret="short", audience="a", issuer="i")
    assert (await short.identify(["x"]))["reason"] == "not_configured"
