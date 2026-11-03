"""The erased-account sentinel: what a departing account's id becomes in rows
that are kept for SOMEONE ELSE.

When an account is deleted, rows it touched that belong to another person (a
message it wrote in another patient's thread, a reschedule it proposed on a
patient's booking, the other side of a call room the patient keeps) stay with
that person. The departing account's link is removed from them:

* a nullable account column            -> NULL
* a NOT NULL account column            -> `ERASED_ACCOUNT_ID`
* a stored display name of the account -> `ERASED_ACCOUNT_NAME` ("Deleted user")

`ERASED_ACCOUNT_ID` is one fixed, documented UUID shared by every erased
account in every service. Unlike a per-account tombstone (e.g. `uuid5(account
id)`), it cannot be linked back to the account it replaced, nor used to tell
two erased accounts apart. It is:

* never a real account: user_service issues random (v4) ids and never this one,
  so no token, principal or event subject can carry it;
* never fenced: `fence_subject` refuses it (a fence is per real account);
* never a grantee: the erasure guard refuses a caller bound to it (401) and any
  ordinary (non-purge) write that newly attaches data to it (409
  `referenced_account_erased`), exactly as for a fenced account. Only a purge
  session (`mark_erasure_session`) writes it.

Clinical authorship in another patient's record (who ordered, recorded,
reviewed) is NOT replaced by the sentinel: services keep the opaque account id
there and list it in their receipt's `retained` (record-keeping and the
patient's right to know who acted on their record).
"""

from __future__ import annotations

import uuid

# Fixed and documented; the "dead" tail makes it recognisable in a row dump.
ERASED_ACCOUNT_ID = uuid.UUID("00000000-0000-0000-0000-00000000dead")
ERASED_ACCOUNT_ID_STR = str(ERASED_ACCOUNT_ID)

# The existing display convention for a departed person in kept records.
ERASED_ACCOUNT_NAME = "Deleted user"


def is_erased_account(value: object) -> bool:
    """Whether `value` (UUID or string) is the erased-account sentinel."""
    if isinstance(value, uuid.UUID):
        return value == ERASED_ACCOUNT_ID
    if isinstance(value, str):
        try:
            return uuid.UUID(value) == ERASED_ACCOUNT_ID
        except ValueError:
            return False
    return False


def erased_link(nullable: bool) -> uuid.UUID | None:
    """The replacement for a departing account's id in a kept row: NULL where
    the column allows it, otherwise the sentinel."""
    return None if nullable else ERASED_ACCOUNT_ID


__all__ = [
    "ERASED_ACCOUNT_ID",
    "ERASED_ACCOUNT_ID_STR",
    "ERASED_ACCOUNT_NAME",
    "erased_link",
    "is_erased_account",
]
