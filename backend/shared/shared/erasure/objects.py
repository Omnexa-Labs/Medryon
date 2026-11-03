"""Erasing personal-data objects from Cloud Storage: every generation, for good.

A generation-pinned delete of the object a row names is not an erasure:

* a NONCURRENT generation (a bucket that had versioning on) stays readable;
* a SOFT-DELETED generation (a bucket with a soft-delete policy) stays
  restorable until its `hardDeleteTime`, and disabling soft delete later does
  NOT shorten that: objects soft-deleted before the change keep their
  original retention;
* a RESTORED copy (an operator restored a soft-deleted object, or a backup)
  is a new generation, so the generation a row remembers is "not found"
  while the bytes are live again.

`erase_object(bucket, name)` therefore works on the object NAME:

1. every live and noncurrent generation (`list_blobs(versions=True)`, exact
   name) is deleted by generation, `if_generation_match` pinned; not found
   means already gone;
2. any soft-deleted generation (`list_blobs(soft_deleted=True)`) raises
   `ObjectRetained`, including after soft delete is disabled. GCS retains
   the ORIGINAL until its original hard-delete time; restoring only creates
   a live copy and cannot shorten retention. No restore is attempted;
3. it lists again until a round finds nothing (bounded): a race that
   re-creates a generation raises `ObjectErasureIncomplete` instead of
   being called done.

`erase_prefix(bucket, prefix)` does the same for every object under a prefix,
for stores whose keys are scoped to an account (or to a thread/application
that goes with it), so objects removed EARLIER — soft-deleted before the
erasure, with no row left to name them — are reached too.

`purge_soft_deleted(bucket, apply=...)` is the operator sweep
(scripts/deploy/purge_soft_deleted_objects.py) is a compatibility name for a
READ-ONLY inventory. Even its legacy `apply` option cannot hard-delete retained
objects. It reports their deadline so an operator can wait and verify again.

The google-cloud-storage SDK is not imported here: callers pass their own
`Bucket` (any object with the same methods — tests use
`shared.testing.gcs.FakeBucket`), so services without the SDK still import
`shared.erasure`. Nothing here logs or returns an object name: names can
carry identifiers, and the counts are all a caller needs.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

#: Receipt `external` value: every generation (live, noncurrent, soft-deleted)
#: of every object was erased through the Cloud Storage API.
ALL_GENERATIONS_DELETED = "all_generations_deleted"
#: The 503 code a purge answers while a bucket still retains soft-deleted bytes.
SOFT_DELETE_ENABLED_CODE = "STORAGE_SOFT_DELETE_ENABLED"

# A clean object costs two list calls; one with something to erase, four.
_MAX_ROUNDS = 3
_TIMEOUT = 30


class ObjectRetained(RuntimeError):
    """Soft-deleted generations remain and cannot be erased now.

    `retention_seconds` is the bucket's CURRENT retention (possibly 0), or None
    when the policy could not be read (no `storage.buckets.get`).
    `hard_delete_time` is the latest moment a retained generation is kept
    (the provider erases it then), when the provider reported one.
    """

    code = SOFT_DELETE_ENABLED_CODE

    def __init__(
        self,
        bucket: str,
        *,
        retention_seconds: int | None,
        hard_delete_time: datetime | None,
        generations: int,
    ) -> None:
        why = (
            f"soft delete retention is {retention_seconds}s"
            if retention_seconds is not None
            else "its soft-delete policy could not be read"
        )
        super().__init__(f"bucket {bucket} retains {generations} soft-deleted generation(s): {why}")
        self.bucket = bucket
        self.retention_seconds = retention_seconds
        self.hard_delete_time = hard_delete_time
        self.generations = generations


class ObjectErasureIncomplete(RuntimeError):
    """Generations were still listed after every round; not erased."""


@dataclass(frozen=True)
class ObjectErasure:
    """What one erasure removed. Counts only."""

    #: Distinct object names that had any generation.
    objects: int = 0
    #: Live and noncurrent generations deleted.
    generations_deleted: int = 0
    #: Legacy counter; always zero. GCS cannot purge retained generations early.
    soft_deleted_purged: int = 0

    @property
    def found(self) -> bool:
        return bool(self.generations_deleted or self.soft_deleted_purged)

    def __add__(self, other: ObjectErasure) -> ObjectErasure:
        return ObjectErasure(
            self.objects + other.objects,
            self.generations_deleted + other.generations_deleted,
            self.soft_deleted_purged + other.soft_deleted_purged,
        )


@dataclass(frozen=True)
class SoftDeletedPurge:
    """Read-only retention inventory (legacy name retained for callers)."""

    soft_deleted: int = 0
    purged: int = 0
    #: Generations whose name has a live object: restoring would replace it.
    skipped_live: int = 0
    retention_seconds: int = 0
    hard_delete_time: datetime | None = None


# ── provider errors, without importing google.api_core ──────────────────────
def _status(exc: BaseException) -> int | None:
    code = getattr(exc, "code", None)
    try:
        return int(code) if code is not None else None
    except (TypeError, ValueError):
        return None


def _not_found(exc: BaseException) -> bool:
    return isinstance(exc, FileNotFoundError) or (
        type(exc).__name__ == "NotFound" or _status(exc) == 404
    )


def _forbidden(exc: BaseException) -> bool:
    return type(exc).__name__ == "Forbidden" or _status(exc) == 403


def _bucket_name(bucket: Any) -> str:
    return str(getattr(bucket, "name", "") or "<bucket>")


def soft_delete_retention_seconds(bucket: Any) -> int:
    """The bucket's current soft-delete retention in seconds (0 = disabled).

    Reloads the bucket metadata (needs `storage.buckets.get`).
    """
    bucket.reload(timeout=_TIMEOUT)
    policy = getattr(bucket, "soft_delete_policy", None)
    seconds = getattr(policy, "retention_duration_seconds", None) if policy else None
    return int(seconds or 0)


# ── the rounds ───────────────────────────────────────────────────────────────
def _delete_generation(bucket: Any, name: str, generation: int) -> bool:
    try:
        bucket.delete_blob(
            name, generation=generation, if_generation_match=generation, timeout=_TIMEOUT
        )
    except Exception as exc:
        if _not_found(exc):
            return False
        raise
    return True


def _retained(bucket: Any, soft: list[Any], retention: int | None) -> ObjectRetained:
    times = [t for t in (getattr(b, "hard_delete_time", None) for b in soft) if t is not None]
    return ObjectRetained(
        _bucket_name(bucket),
        retention_seconds=retention,
        hard_delete_time=max(times) if times else None,
        generations=len(soft),
    )


def _policy(bucket: Any, soft: list[Any]) -> None:
    """Report retained originals regardless of the bucket's current policy."""
    try:
        retention = soft_delete_retention_seconds(bucket)
    except Exception as exc:
        if _forbidden(exc):
            raise _retained(bucket, soft, None) from exc
        raise
    raise _retained(bucket, soft, retention)


def _listed(blobs: Iterable[Any], match: Callable[[str], bool]) -> list[Any]:
    return sorted(
        (b for b in blobs if match(b.name)),
        key=lambda b: (b.name, int(b.generation or 0)),
    )


def _erase(bucket: Any, prefix: str, match: Callable[[str], bool]) -> ObjectErasure:
    names: set[str] = set()
    deleted = 0
    for _ in range(_MAX_ROUNDS + 1):
        live = _listed(bucket.list_blobs(prefix=prefix, versions=True), match)
        for blob in live:
            names.add(blob.name)
            deleted += _delete_generation(bucket, blob.name, int(blob.generation))
        soft = _listed(bucket.list_blobs(prefix=prefix, soft_deleted=True), match)
        if soft:
            _policy(bucket, soft)
        if not live and not soft:
            return ObjectErasure(len(names), deleted)
    raise ObjectErasureIncomplete("object generations were still listed after every round")


def erase_object(bucket: Any, name: str) -> ObjectErasure:
    """Erase every generation of exactly `name` (see the module docstring).

    Raises `ObjectRetained` while the bucket keeps soft-deleted copies,
    `ObjectErasureIncomplete` when generations keep appearing, and any other
    provider error as is. An object that never existed is a zero erasure.
    """
    if not name:
        raise ValueError("an object name is required")
    return _erase(bucket, name, lambda candidate: candidate == name)


def erase_prefix(bucket: Any, prefix: str) -> ObjectErasure:
    """Erase every generation of every object whose name starts with `prefix`.

    `prefix` must be non-empty and should end with `/` so `a/1/` never
    matches `a/10/...`. Same errors as `erase_object`.
    """
    if not prefix:
        raise ValueError("refusing to erase a whole bucket: a prefix is required")
    return _erase(bucket, prefix, lambda candidate: candidate.startswith(prefix))


def purge_soft_deleted(bucket: Any, *, apply: bool, prefix: str | None = None) -> SoftDeletedPurge:
    """Inspect retained generations without restoring or deleting anything.

    `apply` remains accepted for old operator commands, but is read-only too.
    GCS alone expires these originals; a current policy of zero changes no
    existing hard-delete deadline. A failed list/metadata request propagates.
    """
    soft = _listed(bucket.list_blobs(prefix=prefix, soft_deleted=True), lambda _: True)
    retention = soft_delete_retention_seconds(bucket)
    times = [blob.hard_delete_time for blob in soft if blob.hard_delete_time is not None]
    return SoftDeletedPurge(
        soft_deleted=len(soft),
        retention_seconds=retention,
        hard_delete_time=max(times) if times else None,
    )


__all__ = [
    "ALL_GENERATIONS_DELETED",
    "SOFT_DELETE_ENABLED_CODE",
    "ObjectErasure",
    "ObjectErasureIncomplete",
    "ObjectRetained",
    "SoftDeletedPurge",
    "erase_object",
    "erase_prefix",
    "purge_soft_deleted",
    "soft_delete_retention_seconds",
]
