"""Account erasure plumbing shared by every service that holds account data.

- `fence`: durable per-service fences that stop erased accounts' data being
  recreated by old tokens, in-flight requests, queued events and workers.
- `receipts`: the signed, account- and request-correlated completion receipt
  every deletion participant answers with, and its verification.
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

__all__ = [
    "ERASURE_FENCE_TABLE",
    "RECEIPT_VERSION",
    "REQUEST_ID_HEADER",
    "STATE_COMPLETED",
    "SUBJECT_COLUMNS",
    "ErasedAccountReferenced",
    "ErasureFenced",
    "ReceiptError",
    "assert_not_fenced",
    "current_subject",
    "deletion_request_id",
    "enable_erasure_guard",
    "fence_subject",
    "guarded",
    "install_erasure_fence",
    "is_fenced",
    "issue_receipt",
    "mark_erasure_session",
    "purge_response",
    "reset_request_subject",
    "resolve_deletion_request_id",
    "set_request_subject",
    "subject_context",
    "verify_receipt",
]
