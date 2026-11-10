"""Medicine identity from the MedAPP unified intelligence gateway (ADR 0032).

FacilityOS adapter for the `MedicationKnowledge` port: POSTs each prescribed
medicine NAME to the MIL capability `normalize_medication` as consumer
`facilityos`, with FacilityOS's own service identity. No patient, visit,
facility or prescriber identifier leaves; the gateway screens text again.
Never raises — a failure is `unavailable` with a reason, never "no problem".
"""

from __future__ import annotations

import asyncio

import httpx
from shared.auth import issue_service_token

PATH = "/v1/medical-grounding/gateway/capabilities/normalize_medication"
MAX_NAMES = 10
LIMITS = [
    "identity_only_not_interactions_or_dose",
    "rxnorm_is_us_vocabulary_not_national_registration",
]

# Test seam (an httpx transport); None in service.
transport: httpx.AsyncBaseTransport | None = None


class GatewayMedicationKnowledge:
    def __init__(
        self, base_url: str, *, secret: str, audience: str, issuer: str, timeout: float = 5.0
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.secret, self.audience, self.issuer = secret, audience, issuer
        self.timeout = timeout

    async def identify(self, names: list[str]) -> dict:
        if not self.base_url or len(self.secret) < 32:
            return {
                "status": "unavailable",
                "reason": "not_configured",
                "source": None,
                "medicines": [],
                "limits": LIMITS,
            }
        token = issue_service_token(
            service="facilityos_service",
            secret=self.secret,
            audience=self.audience,
            issuer=self.issuer,
        )
        async with httpx.AsyncClient(
            base_url=self.base_url,
            timeout=self.timeout,
            trust_env=False,
            follow_redirects=False,
            transport=transport,
        ) as client:

            async def one(name: str) -> dict:
                try:
                    response = await client.post(
                        PATH,
                        json={
                            "consumer": "facilityos",
                            "input": {"name": name[:120], "max_candidates": 3},
                        },
                        headers={"Authorization": f"Bearer {token}"},
                    )
                    body = response.json() if response.status_code == 200 else None
                except (httpx.HTTPError, ValueError):
                    body = None
                if not isinstance(body, dict) or body.get("capability") != "normalize_medication":
                    return {"medication": name, "status": "unavailable"}
                status = str(body.get("status"))
                rows = [r for r in body.get("data") or [] if isinstance(r, dict)]
                top = rows[0] if rows and status == "ok" else {}
                return {
                    "medication": name,
                    "status": status,
                    "rxcui": top.get("rxcui"),
                    "rxnorm_name": top.get("name"),
                    "ingredients": [
                        i.get("name") for i in top.get("ingredients") or [] if i.get("name")
                    ][:6],
                    "candidates": [
                        {"rxcui": r.get("rxcui"), "name": r.get("name")} for r in rows[:3]
                    ]
                    if status == "ambiguous"
                    else [],
                    "warnings": [str(w)[:200] for w in body.get("warnings") or []][:4],
                }

            medicines = await asyncio.gather(*(one(n) for n in names[:MAX_NAMES]))
        if all(m["status"] == "unavailable" for m in medicines):
            return {
                "status": "unavailable",
                "reason": "gateway_unavailable",
                "source": None,
                "medicines": [],
                "limits": LIMITS,
            }
        return {
            "status": "checked",
            "reason": None,
            "source": "rxnorm via medapp intelligence gateway",
            "medicines": list(medicines),
            "limits": LIMITS,
        }
