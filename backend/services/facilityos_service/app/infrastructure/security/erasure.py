"""The control store's part of account erasure (see `app/application/erasure.py`)."""

from shared.erasure import fence_subject
from sqlalchemy import delete

from app.infrastructure.persistence.control import ContextGrant, FacilityContext, LinkAttempt


class SqlControlErasure:
    def __init__(self, sessions):
        self.sessions = sessions

    async def erase(self, subject: str, request_id: str | None) -> dict[str, int]:
        """Fence first, then delete the account's grants, contexts and link attempts,
        in one committed transaction."""
        async with self.sessions.begin() as session:
            await fence_subject(session, subject, request_id)
            counts = {}
            for key, model in (
                ("context_grants", ContextGrant),
                ("facility_contexts", FacilityContext),
                ("link_attempts", LinkAttempt),
            ):
                result = await session.execute(
                    delete(model)
                    .where(model.subject == subject)
                    .execution_options(synchronize_session=False)
                )
                counts[key] = int(result.rowcount or 0)
            return counts
