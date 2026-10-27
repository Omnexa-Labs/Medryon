"""Professions, verified service capabilities and purpose-limited sharing (ClinicianOS).

One registry every service reads, so a profession or service means the same thing in
onboarding, the directories, booking, Inbox, EHR and nutrition (COS-FR-063).

Rules:
- A profession is a verified credential, not a label. Doctors and nurses keep their
  account roles; every other profession is account role ``allied`` with a verified
  ``profession`` held by the allied directory (``allied_service``).
- A **service capability** (e.g. ``nutrition_consultation``,
  ``specialist_consultation:cardiology``) is granted only when a reviewer approves the
  credential evidence for it in onboarding. Directories store the granted capabilities
  and report them in ``ClinicalEligibility.capabilities``. Nothing is derived from
  free text a professional can edit (specialty, biography).
- Permissions come from the profession entry below, never from copying doctor powers.
  An unknown profession or service has no clinical privilege.
- A **service definition** (intake questions, reviewed-output sections) is clinical
  content. It is usable only while ``status == "approved"`` with a governance
  reference, recorded by an operator in the booking service's catalogue. The seeds
  here are proposals: they ask only for the patient's own words, and carry no
  protocol, threshold or diagnostic rule.
- **Purpose-limited sharing**: medication use, lifestyle, wellbeing and nutrition data
  are private to the patient. A record or clinical-care grant never includes them; the
  patient grants each purpose separately, to a named professional, for a duration.
"""

import re
from typing import Literal

from pydantic import BaseModel, Field

BaseRole = Literal["doctor", "nurse", "allied"]
CLINICAL_ROLES: frozenset[str] = frozenset({"doctor", "nurse", "allied"})

ProfessionCode = Literal[
    "doctor",
    "nurse",
    "pharmacist",
    "dietitian",
    "midwife",
    "physiotherapist",
    "mental_health",
]


class Profession(BaseModel):
    code: str
    label: str
    base_role: BaseRole
    license_kind: str
    # What this profession may do anywhere in ClinicianOS. False is the default.
    may_prescribe: bool = False
    may_order_diagnostics: bool = False
    may_record_observations: bool = False
    # Encounter modes the profession may run (video only once media is qualified).
    modes: tuple[str, ...] = ("messaging",)
    # Services a reviewer may grant to this profession.
    grantable_services: tuple[str, ...] = ()


PROFESSIONS: dict[str, Profession] = {
    p.code: p
    for p in (
        Profession(
            code="doctor",
            label="Doctor",
            base_role="doctor",
            license_kind="medical_license",
            may_prescribe=True,
            may_order_diagnostics=True,
            may_record_observations=True,
            modes=("messaging", "in_person", "video"),
            grantable_services=("general_consultation", "specialist_consultation"),
        ),
        Profession(
            code="nurse",
            label="Nurse",
            base_role="nurse",
            license_kind="nursing_license",
            may_record_observations=True,
            modes=("messaging", "home_visit", "video"),
            grantable_services=("nursing_visit",),
        ),
        Profession(
            code="pharmacist",
            label="Pharmacist",
            base_role="allied",
            license_kind="pharmacy_license",
            modes=("messaging", "video"),
            grantable_services=("medication_review",),
        ),
        Profession(
            code="dietitian",
            label="Dietitian",
            base_role="allied",
            license_kind="dietetics_license",
            may_record_observations=True,
            modes=("messaging", "in_person", "video"),
            grantable_services=("nutrition_consultation",),
        ),
        Profession(
            code="midwife",
            label="Midwife",
            base_role="allied",
            license_kind="midwifery_license",
            may_record_observations=True,
            modes=("messaging", "in_person", "home_visit", "video"),
            grantable_services=("maternal_care",),
        ),
        Profession(
            code="physiotherapist",
            label="Physiotherapist",
            base_role="allied",
            license_kind="physiotherapy_license",
            may_record_observations=True,
            modes=("messaging", "in_person", "home_visit", "video"),
            grantable_services=("rehabilitation",),
        ),
        Profession(
            code="mental_health",
            label="Mental health professional",
            base_role="allied",
            license_kind="mental_health_license",
            modes=("messaging", "in_person", "video"),
            grantable_services=("mental_health_session",),
        ),
    )
}
ALLIED_PROFESSIONS: tuple[str, ...] = tuple(
    code for code, p in PROFESSIONS.items() if p.base_role == "allied"
)

PurposeCode = Literal["medication_use", "lifestyle", "wellbeing", "nutrition"]
PURPOSES: dict[str, str] = {
    "medication_use": "Medicines you track: doses you reported, missed or skipped, and concerns",
    "lifestyle": "Sleep, water, steps and workouts you logged",
    "wellbeing": "Mood and stress you logged (sensitive)",
    "nutrition": "Nutrition goals, restrictions, plans and what you reported eating",
}
SENSITIVE_PURPOSES: frozenset[str] = frozenset({"wellbeing"})


class IntakeQuestion(BaseModel):
    key: str = Field(pattern=r"^[a-z][a-z0-9_]{0,39}$")
    label: str = Field(max_length=200)
    kind: Literal["text", "choice", "yes_no"] = "text"
    choices: tuple[str, ...] = ()
    required: bool = False
    max_length: int = Field(default=1000, le=4000)
    # Sensitive answers are shown only to the accepting professional.
    sensitive: bool = False


class OutputSection(BaseModel):
    key: str = Field(pattern=r"^[a-z][a-z0-9_]{0,39}$")
    label: str = Field(max_length=120)
    # Shown to the patient once the professional publishes the reviewed output.
    patient_visible: bool = True


class ServiceDefinition(BaseModel):
    code: str = Field(pattern=r"^[a-z][a-z0-9_]{0,63}$")
    label: str
    professions: tuple[str, ...]
    # Capability the professional must hold (verified); specialist services add
    # ":<specialty>" to it.
    capability: str
    intake: tuple[IntakeQuestion, ...]
    outputs: tuple[OutputSection, ...]
    # Patient-granted purposes the professional may ask for in this service.
    purposes: tuple[str, ...] = ()
    sensitive: bool = False


def _q(key, label, **kw):
    return IntakeQuestion(key=key, label=label, **kw)


def _o(key, label, visible=True):
    return OutputSection(key=key, label=label, patient_visible=visible)


_REASON = _q("reason", "What would you like help with?", required=True, max_length=2000)
_GOALS = _q("goals", "What would you like to get out of this consultation?")
_ASSESS = _o("assessment", "Professional's assessment")
_PLAN = _o("plan", "Plan and next steps")
_SAFETY = _o("when_to_get_help", "When to get help")
_PRIVATE = _o("private_note", "Private professional note", visible=False)

# Proposed seeds. Each needs governance approval in the catalogue before it is offered.
SERVICE_SEEDS: dict[str, ServiceDefinition] = {
    s.code: s
    for s in (
        ServiceDefinition(
            code="general_consultation",
            label="General consultation",
            professions=("doctor",),
            capability="general_consultation",
            intake=(_REASON,),
            outputs=(_ASSESS, _PLAN, _SAFETY, _PRIVATE),
        ),
        ServiceDefinition(
            code="specialist_consultation",
            label="Specialist consultation",
            professions=("doctor",),
            capability="specialist_consultation",
            intake=(
                _REASON,
                _q("referred_by", "Were you referred by another professional? Who?"),
                _q("prior_tests", "Tests or reports you already have for this problem"),
            ),
            outputs=(_ASSESS, _PLAN, _SAFETY, _o("disposition", "Specialist opinion"), _PRIVATE),
        ),
        ServiceDefinition(
            code="nursing_visit",
            label="Nursing visit",
            professions=("nurse",),
            capability="nursing_visit",
            intake=(_REASON, _q("access", "Anything the nurse should know about access")),
            outputs=(_ASSESS, _PLAN, _SAFETY, _PRIVATE),
        ),
        ServiceDefinition(
            code="medication_review",
            label="Medication review",
            professions=("pharmacist",),
            capability="medication_review",
            intake=(
                _REASON,
                _q("concerns", "Side effects or concerns about your medicines"),
            ),
            outputs=(
                _o("review", "Medication review"),
                _o("recommendation", "Recommendation to your prescriber"),
                _SAFETY,
                _PRIVATE,
            ),
            purposes=("medication_use",),
        ),
        ServiceDefinition(
            code="nutrition_consultation",
            label="Nutrition consultation",
            professions=("dietitian",),
            capability="nutrition_consultation",
            intake=(_REASON, _GOALS),
            outputs=(_ASSESS, _o("nutrition_plan", "Nutrition plan"), _SAFETY, _PRIVATE),
            purposes=("nutrition", "lifestyle"),
        ),
        ServiceDefinition(
            code="maternal_care",
            label="Maternal care",
            professions=("midwife",),
            capability="maternal_care",
            intake=(_REASON, _q("weeks", "How many weeks pregnant are you, if you know?")),
            outputs=(_ASSESS, _o("care_plan", "Maternal care plan"), _SAFETY, _PRIVATE),
        ),
        ServiceDefinition(
            code="rehabilitation",
            label="Physiotherapy and rehabilitation",
            professions=("physiotherapist",),
            capability="rehabilitation",
            intake=(_REASON, _GOALS, _q("daily_activities", "Activities that are hard for you")),
            outputs=(
                _o("functional_assessment", "Functional assessment"),
                _o("programme", "Exercise and activity programme"),
                _SAFETY,
                _PRIVATE,
            ),
            purposes=("lifestyle",),
        ),
        ServiceDefinition(
            code="mental_health_session",
            label="Mental health session",
            professions=("mental_health",),
            capability="mental_health_session",
            intake=(
                _q("reason", "What would you like help with?", required=True, sensitive=True),
                _q(
                    "contact_preference",
                    "How should the professional contact you between sessions?",
                    kind="choice",
                    choices=("In the app only", "Phone call", "No contact between sessions"),
                ),
            ),
            outputs=(_o("plan", "Agreed plan"), _SAFETY, _PRIVATE),
            purposes=("wellbeing",),
            sensitive=True,
        ),
    )
}


def holds(capabilities: list[str] | tuple[str, ...], capability: str) -> bool:
    """True when a verified capability covers ``capability`` exactly.

    ``specialist_consultation:cardiology`` covers itself only; a bare
    ``specialist_consultation`` is never granted (a specialty is always named).
    """
    return capability in set(capabilities)


# A reviewer names the specialty of a specialist grant; it is a code, never free text.
SPECIALTY_CODE = re.compile(r"^[a-z][a-z_]{1,39}$")
SPECIALIST_CONSULTATION = "specialist_consultation"
MAX_GRANTED_SERVICES = 20


def capability_grantable(profession: str | None, capability: str) -> bool:
    """Whether a reviewer may grant ``capability`` to ``profession``.

    ``specialist_consultation`` is grantable only as
    ``specialist_consultation:<specialty_code>``; every other service is
    granted bare. An unknown profession or service is never grantable.
    """
    entry = PROFESSIONS.get(profession or "")
    if entry is None or not isinstance(capability, str):
        return False
    base, separator, specialty = capability.partition(":")
    if base not in entry.grantable_services:
        return False
    if base == SPECIALIST_CONSULTATION:
        return bool(separator) and SPECIALTY_CODE.fullmatch(specialty) is not None
    return not separator


def granted_capabilities(profession: str | None, capabilities) -> list[str]:
    """The stored grants that are still valid for ``profession``, sorted and unique.

    Directories report only these; anything else stored (an old label such as
    ``nutrition_practitioner`` or a grant for another profession) confers nothing.
    """
    return sorted(
        {
            c
            for c in capabilities or ()
            if isinstance(c, str) and capability_grantable(profession, c)
        }
    )


def base_role_of(profession: str | None) -> str | None:
    entry = PROFESSIONS.get(profession or "")
    return entry.base_role if entry else None


def permits(profession: str | None, action: str) -> bool:
    """Profession-level permission; an unknown profession has none."""
    entry = PROFESSIONS.get(profession or "")
    return bool(entry and getattr(entry, action, False))


# ── Purpose-limited sharing: who may ask for a purpose (doc 18) ─────────────────

# Purposes held as EHR purpose grants. `nutrition` is nutrition_service's own care
# grant (the person shares from the nutrition care screen), never an EHR grant.
EHR_PURPOSES: tuple[str, ...] = ("medication_use", "lifestyle", "wellbeing")
# A verified doctor may ask for these without a further service capability.
DOCTOR_REQUESTABLE_PURPOSES: tuple[str, ...] = ("medication_use", "lifestyle")


def requestable_purposes(role: str | None, profession: str | None, capabilities) -> frozenset[str]:
    """Purposes a verified professional may ASK a patient for.

    A doctor may ask for ``DOCTOR_REQUESTABLE_PURPOSES``. Anyone (doctor, nurse or
    allied) may also ask for the purposes of a service whose capability a reviewer
    granted them (``ServiceDefinition.purposes``): a dietitian holding
    ``nutrition_consultation`` may ask for nutrition and lifestyle, a mental-health
    professional holding ``mental_health_session`` for wellbeing. An unknown
    profession, a profession that contradicts the role, or a capability the
    profession cannot hold gives nothing. Asking grants nothing: only the patient
    shares, and they may refuse.
    """
    code = profession or role
    if code not in PROFESSIONS or base_role_of(code) != role:
        return frozenset()
    held = {c.partition(":")[0] for c in granted_capabilities(code, capabilities)}
    purposes: set[str] = set(DOCTOR_REQUESTABLE_PURPOSES) if code == "doctor" else set()
    for service in SERVICE_SEEDS.values():
        if code in service.professions and service.capability in held:
            purposes.update(service.purposes)
    return frozenset(purposes & set(PURPOSES))
