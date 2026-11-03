"""Account erasure plumbing shared by every service that holds account data.

- `fence`: durable per-service fences that stop erased accounts' data being
  recreated by old tokens, in-flight requests, queued events and workers.
- `receipts`: the signed, account- and request-correlated completion receipt
  every deletion participant answers with, and its verification.
- `sentinel`: `ERASED_ACCOUNT_ID` / `ERASED_ACCOUNT_NAME`, what a departing
  account's id and name become in rows kept for someone else.
- `objects`: erasing personal-data objects from Cloud Storage — every
  generation, soft-deleted ones included, or `ObjectRetained` (no receipt).
"""

from .fence import (
    ERASURE_FENCE_TABLE,
    SUBJECT_COLUMNS,
    ErasedAccountReferenced,
    ErasureFenced,
    assert_not_fenced,
    current_subject,
    enable_erasure_guard,
    fence_subject,
    guarded,
    install_erasure_fence,
    is_fenced,
    mark_erasure_session,
    reset_request_subject,
    set_request_subject,
    subject_context,
)
from .objects import (
    ALL_GENERATIONS_DELETED,
    SOFT_DELETE_ENABLED_CODE,
    ObjectErasure,
    ObjectErasureIncomplete,
    ObjectRetained,
    SoftDeletedPurge,
    erase_object,
    erase_prefix,
    purge_soft_deleted,
    soft_delete_retention_seconds,
)
from .receipts import (
    RECEIPT_VERSION,
    REQUEST_ID_HEADER,
    STATE_COMPLETED,
    ReceiptError,
    deletion_request_id,
    issue_receipt,
    purge_response,
    resolve_deletion_request_id,
    verify_receipt,
)
from .sentinel import (
    ERASED_ACCOUNT_ID,
    ERASED_ACCOUNT_ID_STR,
    ERASED_ACCOUNT_NAME,
    erased_link,
    is_erased_account,
)

__all__ = [
    "ALL_GENERATIONS_DELETED",
    "ERASED_ACCOUNT_ID",
    "ERASED_ACCOUNT_ID_STR",
    "ERASED_ACCOUNT_NAME",
    "ERASURE_FENCE_TABLE",
    "RECEIPT_VERSION",
    "REQUEST_ID_HEADER",
    "SOFT_DELETE_ENABLED_CODE",
    "STATE_COMPLETED",
    "SUBJECT_COLUMNS",
    "ErasedAccountReferenced",
    "ErasureFenced",
    "ObjectErasure",
    "ObjectErasureIncomplete",
    "ObjectRetained",
    "ReceiptError",
    "SoftDeletedPurge",
    "assert_not_fenced",
    "current_subject",
    "deletion_request_id",
    "enable_erasure_guard",
    "erase_object",
    "erase_prefix",
    "erased_link",
    "fence_subject",
    "guarded",
    "install_erasure_fence",
    "is_erased_account",
    "is_fenced",
    "issue_receipt",
    "mark_erasure_session",
    "purge_response",
    "purge_soft_deleted",
    "reset_request_subject",
    "resolve_deletion_request_id",
    "set_request_subject",
    "soft_delete_retention_seconds",
    "subject_context",
    "verify_receipt",
]
