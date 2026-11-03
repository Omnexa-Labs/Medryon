"""shared.erasure.objects: every generation of a personal-data object, for good."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from shared.erasure import (
    ObjectErasure,
    ObjectRetained,
    erase_object,
    erase_prefix,
    purge_soft_deleted,
)
from shared.testing.gcs import (
    LIVE,
    NONCURRENT,
    SOFT,
    FakeBucket,
    Forbidden,
    NotFound,
)

NAME = "lab-results/0123456789abcdef0123456789abcdef"


def test_live_and_noncurrent_generations_are_all_deleted():
    bucket = FakeBucket(versioning=True)
    bucket.put(NAME, b"v1")
    bucket.put(NAME, b"v2")  # v1 becomes noncurrent
    bucket.put(NAME + "-other", b"neighbour")  # same prefix, different name
    assert bucket.states(NAME) == [LIVE, NONCURRENT]

    erased = erase_object(bucket, NAME)

    assert erased == ObjectErasure(objects=1, generations_deleted=2, soft_deleted_purged=0)
    assert bucket.states(NAME) == []
    assert bucket.states(NAME + "-other") == [LIVE]
    # Nothing soft-deleted: the bucket policy is never read.
    assert "reload" not in bucket.calls


def test_a_missing_object_is_a_zero_erasure():
    bucket = FakeBucket()
    erased = erase_object(bucket, NAME)
    assert erased == ObjectErasure()
    assert not erased.found
    assert bucket.calls == ["list_blobs", "list_blobs"]


def test_disabling_policy_does_not_erase_original_or_restore_it():
    bucket = FakeBucket(retention_seconds=7 * 86400)
    bucket.put(NAME, b"original")
    bucket.delete_blob(NAME)
    deadline = bucket.generations[0].hard_delete_time
    bucket.retention_seconds = 0
    bucket.put(NAME, b"restored-backup")
    with pytest.raises(ObjectRetained) as raised:
        erase_object(bucket, NAME)
    assert raised.value.retention_seconds == 0
    assert raised.value.hard_delete_time == deadline
    assert bucket.states(NAME) == [SOFT]
    assert "restore_blob" not in bucket.calls
    bucket.expire_soft_deleted(deadline + timedelta(seconds=1))
    assert erase_object(bucket, NAME) == ObjectErasure()


def test_retention_above_zero_raises_object_retained():
    bucket = FakeBucket(name="medapp-test-lab-results", retention_seconds=7 * 86400)
    bucket.put(NAME, b"report")

    with pytest.raises(ObjectRetained) as raised:
        erase_object(bucket, NAME)

    error = raised.value
    assert error.code == "STORAGE_SOFT_DELETE_ENABLED"
    assert error.bucket == "medapp-test-lab-results"
    assert error.retention_seconds == 7 * 86400
    assert error.hard_delete_time is not None
    assert error.generations == 1
    assert NAME not in str(error)  # names never leave the helper
    # The live generation was deleted (now soft-deleted); nothing was restored.
    assert bucket.states(NAME) == [SOFT]
    assert "restore_blob" not in bucket.calls

    # Disabling future retention cannot erase an existing retained original.
    bucket.retention_seconds = 0
    with pytest.raises(ObjectRetained):
        erase_object(bucket, NAME)
    bucket.expire_soft_deleted(error.hard_delete_time + timedelta(seconds=1))
    assert erase_object(bucket, NAME) == ObjectErasure()
    assert bucket.states(NAME) == []


def test_an_unreadable_policy_is_retained_not_assumed_off():
    bucket = FakeBucket(reload_error=Forbidden("no storage.buckets.get"))
    bucket.put(NAME, state=SOFT)
    with pytest.raises(ObjectRetained) as raised:
        erase_object(bucket, NAME)
    assert raised.value.retention_seconds is None
    assert bucket.states(NAME) == [SOFT]


def test_other_reload_errors_propagate():
    bucket = FakeBucket(reload_error=RuntimeError("network"))
    bucket.put(NAME, state=SOFT)
    with pytest.raises(RuntimeError, match="network"):
        erase_object(bucket, NAME)


def test_prefix_sweep_catches_objects_soft_deleted_earlier():
    bucket = FakeBucket(retention_seconds=7 * 86400)
    prefix = "onboarding/app-1/"
    bucket.put(prefix + "doc-a", b"current")
    bucket.put(prefix + "doc-b", b"removed earlier")
    bucket.delete_blob(prefix + "doc-b")  # no row names it any more
    bucket.put("onboarding/app-10/doc", b"another application")
    bucket.retention_seconds = 0

    with pytest.raises(ObjectRetained):
        erase_prefix(bucket, prefix)
    assert bucket.names() == {prefix + "doc-b", "onboarding/app-10/doc"}
    assert "restore_blob" not in bucket.calls
    bucket.expire_soft_deleted(datetime.now(UTC) + timedelta(days=8))
    assert erase_prefix(bucket, prefix) == ObjectErasure()
    assert bucket.names() == {"onboarding/app-10/doc"}


def test_prefix_is_required():
    with pytest.raises(ValueError):
        erase_prefix(FakeBucket(), "")
    with pytest.raises(ValueError):
        erase_object(FakeBucket(), "")


def test_not_found_races_count_as_already_gone():
    bucket = FakeBucket()
    bucket.put(NAME, b"x")
    # Another runner deletes it between our listing and our delete.
    bucket.fail_once["delete_blob"] = NotFound("gone")
    erased = erase_object(bucket, NAME)
    # The delete raced: nothing counted, and the re-listing still finds the
    # generation (the fake kept it) and deletes it in the next round.
    assert erased.generations_deleted == 1
    assert bucket.states(NAME) == []


def test_fake_restore_preserves_original_and_deadline():
    bucket = FakeBucket()
    original = bucket.put(NAME, state=SOFT)
    deadline = bucket.generations[0].hard_delete_time
    restored = bucket.restore_blob(NAME, generation=original, if_generation_match=0)
    assert restored.generation != original
    assert bucket.states(NAME) == [LIVE, SOFT]
    bucket.delete_blob(NAME, generation=restored.generation)
    assert bucket.states(NAME) == [SOFT]
    assert bucket.generations[0].hard_delete_time == deadline
    with pytest.raises(ObjectRetained):
        erase_object(bucket, NAME)


def test_unreadable_soft_deleted_listing_never_completes():
    bucket = FakeBucket()
    bucket.fail_once["list_blobs"] = RuntimeError("listing unavailable")
    with pytest.raises(RuntimeError, match="listing unavailable"):
        erase_object(bucket, NAME)


def test_other_provider_errors_propagate():
    bucket = FakeBucket()
    bucket.put(NAME)
    bucket.fail_once["delete_blob"] = RuntimeError("503 from storage")
    with pytest.raises(RuntimeError, match="503"):
        erase_object(bucket, NAME)


@pytest.mark.parametrize("apply", [False, True])
def test_operator_inventory_never_restores_or_claims_early_purge(apply):
    bucket = FakeBucket(retention_seconds=86400)
    bucket.put("a", state=SOFT)
    bucket.put("live", b"current")
    result = purge_soft_deleted(bucket, apply=apply)
    assert (result.soft_deleted, result.purged) == (1, 0)
    assert result.retention_seconds == 86400
    assert result.hard_delete_time is not None
    assert bucket.states() == [LIVE, SOFT]
    assert "restore_blob" not in bucket.calls and "delete_blob" not in bucket.calls
    bucket.retention_seconds = 0
    assert purge_soft_deleted(bucket, apply=apply).soft_deleted == 1
    bucket.expire_soft_deleted(result.hard_delete_time + timedelta(seconds=1))
    clean = purge_soft_deleted(bucket, apply=apply)
    assert clean.soft_deleted == clean.purged == 0
    assert clean.hard_delete_time is None
