import asyncio
import base64
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import load_pem_private_key

from app.domain.errors import RuleViolation


class UnavailableSigner:
    key_id = "unconfigured"
    scheme = "institutional_attestation_ed25519_v1"
    approval_reference = "unconfigured"

    async def sign(self, payload_hash: str) -> str:
        raise RuleViolation("approved_signing_authority_unavailable", 503)


class InstitutionalSigner:
    scheme = "institutional_attestation_ed25519_v1"

    def __init__(self, path: str, key_id: str, approval_reference: str):
        if not key_id or not approval_reference:
            raise ValueError("Signing requires a key ID and institutional approval reference")
        self.key_id = key_id
        self.approval_reference = approval_reference
        self.key = load_pem_private_key(Path(path).read_bytes(), password=None)
        if not isinstance(self.key, Ed25519PrivateKey):
            raise ValueError("Institutional attestation requires an Ed25519 key")

    async def sign(self, payload_hash: str) -> str:
        raw = await asyncio.to_thread(self.key.sign, bytes.fromhex(payload_hash))
        return base64.b64encode(raw).decode()
