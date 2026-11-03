"""An in-memory Cloud Storage bucket with generations and soft delete.

Implements what `shared.erasure.objects` and the services' GCS adapters call,
with the semantics that matter for erasure:

* every write creates a new generation; `if_generation_match=0` refuses a
  name that has a live generation;
* `versioning=True` keeps the replaced/deleted live generation as
  NONCURRENT; tests may also seed noncurrent generations directly;
* deleting a generation on a bucket with `retention_seconds > 0` makes it
  SOFT-DELETED (with a `hard_delete_time`), otherwise it is gone;
* `restore_blob` copies a soft-deleted generation into a NEW live generation
  (the original stays until its hard-delete time), refusing with `if_generation_match=0`
  when a live generation holds the name;
* `list_blobs(versions=True)` lists live + noncurrent, `soft_deleted=True`
  only soft-deleted, neither only live;
* missing objects raise `NotFound`, failed preconditions `PreconditionFailed`
  (google.api_core's classes when installed, look-alikes otherwise).

`fail_once` injects one-off failures (e.g. a `NotFound` race) by method name.
"""

from __future__ import annotations

import itertools
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

try:  # pragma: no cover - depends on the interpreter
    from google.api_core.exceptions import Forbidden, NotFound, PreconditionFailed
except ImportError:  # pragma: no cover

    class NotFound(Exception):  # type: ignore[no-redef]
        code = 404

    class PreconditionFailed(Exception):  # type: ignore[no-redef]
        code = 412

    class Forbidden(Exception):  # type: ignore[no-redef]
        code = 403


LIVE, NONCURRENT, SOFT = "live", "noncurrent", "soft"


@dataclass
class FakeGeneration:
    name: str
    generation: int
    data: bytes
    state: str = LIVE
    soft_delete_time: datetime | None = None
    hard_delete_time: datetime | None = None
    content_type: str | None = None
    cache_control: str | None = None


@dataclass
class _Policy:
    retention_duration_seconds: int | None


class FakeBlob:
    """A handle, like `google.cloud.storage.Blob`: name + optional generation."""

    def __init__(self, bucket: FakeBucket, name: str, generation: int | None = None) -> None:
        self.bucket = bucket
        self.name = name
        self.generation = generation
        self.cache_control: str | None = None
        self.hard_delete_time: datetime | None = None
        self.soft_delete_time: datetime | None = None

    def upload_from_string(self, data, content_type=None, if_generation_match=None, **_) -> None:
        if isinstance(data, str):
            data = data.encode()
        self.generation = self.bucket.put(
            self.name,
            data,
            if_generation_match=if_generation_match,
            content_type=content_type,
            cache_control=self.cache_control,
        )

    def upload_from_file(self, handle, size=None, content_type=None, if_generation_match=None, **_):
        self.upload_from_string(handle.read(), content_type, if_generation_match)

    def _current(self) -> FakeGeneration:
        found = self.bucket.find(self.name, self.generation)
        if found is None:
            raise NotFound("no such object")
        return found

    def download_as_bytes(self, if_generation_match=None, end=None, **_) -> bytes:
        found = self._current()
        if if_generation_match is not None and found.generation != int(if_generation_match):
            raise PreconditionFailed("generation mismatch")
        data = found.data
        return data if end is None else data[: end + 1]

    def open(self, mode: str = "rb", **_):
        import io

        return io.BytesIO(self._current().data)

    def exists(self, **_) -> bool:
        return self.bucket.find(self.name, self.generation) is not None

    def delete(self, if_generation_match=None, **_) -> None:
        generation = self.generation
        if generation is None:
            current = self.bucket.find(self.name, None)
            if current is None:
                raise NotFound("no such object")
            generation = current.generation
        self.bucket.delete_blob(
            self.name, generation=generation, if_generation_match=if_generation_match
        )


@dataclass
class FakeBucket:
    name: str = "fake-bucket"
    retention_seconds: int = 0
    versioning: bool = False
    #: Raise this from `reload` (e.g. `Forbidden`) to model a caller without
    #: storage.buckets.get.
    reload_error: Exception | None = None
    generations: list[FakeGeneration] = field(default_factory=list)
    calls: list[str] = field(default_factory=list)
    fail_once: dict[str, Exception] = field(default_factory=dict)
    soft_delete_policy: Any = None
    _counter: Any = field(default_factory=lambda: itertools.count(1_000))

    # ── seeding / inspection ────────────────────────────────────────────────
    def put(
        self,
        name: str,
        data: bytes = b"x",
        *,
        state: str = LIVE,
        if_generation_match: int | None = None,
        content_type: str | None = None,
        cache_control: str | None = None,
    ) -> int:
        live = self.find(name, None)
        if if_generation_match == 0 and live is not None and state == LIVE:
            raise PreconditionFailed("object exists")
        if state == LIVE and live is not None:
            self._retire(live)
        generation = next(self._counter)
        row = FakeGeneration(
            name, generation, data, state, content_type=content_type, cache_control=cache_control
        )
        if state == SOFT:
            self._soften(row)
        self.generations.append(row)
        return generation

    def states(self, name: str | None = None) -> list[str]:
        return sorted(g.state for g in self.generations if name is None or g.name == name)

    def expire_soft_deleted(self, at: datetime) -> None:
        """Advance provider retention in a test; the application cannot do this."""
        self.generations[:] = [
            g
            for g in self.generations
            if not (g.state == SOFT and g.hard_delete_time and g.hard_delete_time <= at)
        ]

    def names(self, state: str | None = None) -> set[str]:
        return {g.name for g in self.generations if state is None or g.state == state}

    def find(self, name: str, generation: int | None) -> FakeGeneration | None:
        for row in self.generations:
            if row.name != name or row.state == SOFT:
                continue
            if generation is None and row.state == LIVE:
                return row
            if generation is not None and row.generation == int(generation):
                return row
        return None

    # ── the client surface ──────────────────────────────────────────────────
    def _fail(self, method: str) -> None:
        self.calls.append(method)
        error = self.fail_once.pop(method, None)
        if error is not None:
            raise error

    def blob(self, name: str, generation: int | None = None) -> FakeBlob:
        return FakeBlob(self, name, generation)

    def reload(self, **_) -> None:
        self._fail("reload")
        if self.reload_error is not None:
            raise self.reload_error
        self.soft_delete_policy = _Policy(self.retention_seconds)

    def list_blobs(self, prefix=None, versions=None, soft_deleted=None, **_) -> list[FakeBlob]:
        self._fail("list_blobs")
        if soft_deleted:
            wanted = {SOFT}
        elif versions:
            wanted = {LIVE, NONCURRENT}
        else:
            wanted = {LIVE}
        out = []
        for row in self.generations:
            if row.state in wanted and (not prefix or row.name.startswith(prefix)):
                blob = FakeBlob(self, row.name, row.generation)
                blob.hard_delete_time = row.hard_delete_time
                blob.soft_delete_time = row.soft_delete_time
                out.append(blob)
        return out

    def delete_blob(self, name, generation=None, if_generation_match=None, **_) -> None:
        self._fail("delete_blob")
        row = self.find(name, generation)
        if row is None:
            raise NotFound("no such object")
        if if_generation_match is not None and row.generation != int(if_generation_match):
            raise PreconditionFailed("generation mismatch")
        if row.state == LIVE and self.versioning and generation is None:
            row.state = NONCURRENT
            return
        if self.retention_seconds > 0:
            self._soften(row)
        else:
            self.generations.remove(row)

    def restore_blob(self, name, generation=None, if_generation_match=None, **_) -> FakeBlob:
        self._fail("restore_blob")
        row = next(
            (
                g
                for g in self.generations
                if g.name == name and g.state == SOFT and g.generation == int(generation)
            ),
            None,
        )
        if row is None:
            raise NotFound("no such soft-deleted object")
        live = self.find(name, None)
        if if_generation_match == 0 and live is not None:
            raise PreconditionFailed("a live object exists")
        if live is not None:
            self._retire(live)
        restored = next(self._counter)
        self.generations.append(FakeGeneration(name, restored, row.data, LIVE))
        return FakeBlob(self, name, restored)

    # ── internals ───────────────────────────────────────────────────────────
    def _retire(self, row: FakeGeneration) -> None:
        if self.versioning:
            row.state = NONCURRENT
        elif self.retention_seconds > 0:
            self._soften(row)
        else:
            self.generations.remove(row)

    def _soften(self, row: FakeGeneration) -> None:
        now = datetime.now(UTC)
        row.state = SOFT
        row.soft_delete_time = now
        row.hard_delete_time = now + timedelta(seconds=self.retention_seconds or 7 * 86400)


class FakeClient:
    """`google.cloud.storage.Client` stand-in: one `FakeBucket` per name."""

    def __init__(self, **buckets: FakeBucket) -> None:
        self.buckets: dict[str, FakeBucket] = {}
        for bucket in buckets.values():
            self.buckets[bucket.name] = bucket

    def bucket(self, name: str) -> FakeBucket:
        return self.buckets.setdefault(name, FakeBucket(name=name))

    def add(self, bucket: FakeBucket) -> FakeBucket:
        self.buckets[bucket.name] = bucket
        return bucket


__all__ = [
    "LIVE",
    "NONCURRENT",
    "SOFT",
    "FakeBlob",
    "FakeBucket",
    "FakeClient",
    "FakeGeneration",
    "Forbidden",
    "NotFound",
    "PreconditionFailed",
]
