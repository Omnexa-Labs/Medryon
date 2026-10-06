from dataclasses import replace

from .commands import Command, Commands
from .ports import Signer
from .queries import Queries

# Commands finalized with an institutional signature, and the frozen review each one signs.
SIGNED = {"note.sign": "sign_intent", "prescription.issue": "prescription_intent"}


class SigningWorkflow:
    def __init__(self, commands: Commands, queries: Queries, signer: Signer):
        self.commands = commands
        self.queries = queries
        self.signer = signer

    async def execute(self, actor, command: Command) -> dict:
        # Resolve a lost successful response even if the key provider is now down.
        # The shared command boundary still reauthorizes the original resource.
        receipt = await self.commands.execute(actor, command, receipt_only=True)
        if receipt is not None:
            return receipt
        payload_hash = await self.queries.signing_material(
            actor, command.action, SIGNED[command.action], command.target_id
        )
        # No open database transaction or row locks during key service I/O.
        signature = await self.signer.sign(payload_hash)
        return await self.commands.execute(
            actor, replace(command, evidence={"signature": signature})
        )
