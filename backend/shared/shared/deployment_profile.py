"""Explicit, account-scoped hosted evaluation. Never a production approval.

The deployment supplies the roster, not a request header or JWT extension. A
configuration change rolls the pods; credentials and patient access are still
checked by their owning services. Unit/CI environments stay unchanged unless
the operator explicitly enables this profile.
"""

from __future__ import annotations

import json
import os
from functools import lru_cache
from typing import Literal
from uuid import NAMESPACE_URL, UUID, uuid5

from pydantic import BaseModel, ConfigDict, Field, model_validator

from shared.professions import PROFESSIONS, granted_capabilities

PROFILE_SWITCH = "MEDAPP_HOSTED_TEST_PROFILE"
ROSTER_SETTING = "MEDAPP_TEST_COHORT"


class TestParticipant(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    user_id: UUID
    role: Literal["user", "doctor", "nurse", "allied", "admin"]
    profession: str | None = None
    capabilities: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_profession(self):
        profession = self.profession or self.role
        if self.role in {"doctor", "nurse", "allied"}:
            entry = PROFESSIONS.get(profession)
            if entry is None or entry.base_role != self.role:
                raise ValueError("cohort profession does not match the account role")
            if set(granted_capabilities(profession, self.capabilities)) != set(self.capabilities):
                raise ValueError("cohort service capability exceeds the profession")
        elif self.profession or self.capabilities:
            raise ValueError("non-professional accounts cannot receive professional capabilities")
        return self

    @property
    def authorization_id(self) -> UUID:
        # A deterministic test-authority identifier, never an ActivationReceipt.
        return uuid5(NAMESPACE_URL, f"medapp:hosted-test:{self.user_id}:{self.role}")


class HostedTestProfile(BaseModel):
    model_config = ConfigDict(frozen=True)

    enabled: bool = False
    participants: dict[UUID, TestParticipant] = Field(default_factory=dict)

    def participant(self, subject, role: str | None = None) -> TestParticipant | None:
        if not self.enabled:
            return None
        try:
            participant = self.participants.get(UUID(str(subject)))
        except (ValueError, TypeError):
            return None
        return participant if participant and (role is None or participant.role == role) else None


def require_test_environment(env: str) -> None:
    if env != "test":
        raise ValueError("the hosted test profile requires ENV=test exactly")
    for name in ("ENV", "MEDAPP_AI_ENV"):
        configured = os.getenv(name)
        if configured is not None and configured != "test":
            raise ValueError(f"{name} conflicts with the hosted test profile")


@lru_cache(maxsize=1)
def hosted_test_profile() -> HostedTestProfile:
    flag = os.getenv(PROFILE_SWITCH, "false").lower()
    if flag not in {"true", "false"}:
        raise ValueError(f"{PROFILE_SWITCH} must be true or false")
    if flag == "false":
        return HostedTestProfile()
    require_test_environment(os.getenv("ENV", ""))
    raw = json.loads(os.getenv(ROSTER_SETTING, "[]"))
    if not isinstance(raw, list):
        raise ValueError(f"{ROSTER_SETTING} must be a JSON array")
    participants = [TestParticipant.model_validate(row) for row in raw]
    if len({p.user_id for p in participants}) != len(participants):
        raise ValueError("duplicate hosted-test account IDs")
    return HostedTestProfile(enabled=True, participants={p.user_id: p for p in participants})
