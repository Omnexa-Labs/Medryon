# Structured outpatient chart implementation contract

2026-10-05 · Increment `structured_outpatient_chart_v1` · F07/F10/F11/F12/F13.

This additive contract implements part of the [reconciled specification](01_RECONCILED_SPECIFICATION.md); it does not change its frozen baseline or qualify a clinical release.

## Clinical meaning and ownership

Separate typed records capture allergies (substance, reaction, severity), medication statements (reported dose, route and frequency), history (medical, surgical, family or social), and conditions (longitudinal problem or encounter diagnosis). These are manual chart facts, not medication orders, prescribing advice, interaction checks or imported MedAPP records. No empty list means “no known allergies” or “no medications.”

Every fact retains certainty, lifecycle status, source type and detail, effective and recorded times, local author and role, origin visit, and optional external code/system/version. Manually supplied codes are explicitly unvalidated. Conflicting statements remain separately visible; neither a duplicate label nor a later entry silently reconciles them. Clinicians explicitly resolve conflicts with linked corrections and reasons. A new diagnosis requires the responsible clinician's open encounter in the selected visit. A later linked correction preserves that original encounter association and requires a currently writable visit; it does not rewrite the original signed note.

## Access decision

An eligible clinician with an owned visit or open assigned task, or an eligible nurse with an open visit in their service, may read this patient's longitudinal **structured summary within the same facility**. This includes source and correction history of those structured facts. It does not expand access to old visit notes, other facilities or MedAPP data. Without a current care relationship, the summary and history disappear. Each read is audited and authorization is refreshed under the patient lock.

Writes require an open selected visit: the responsible clinician or its service's nurse. New privileges `allergy.record`, `medication.record`, `history.record`, `condition.record` and `chart.review` are explicit; migration does not grant them to existing staff. Nurses capture unconfirmed patient/caregiver/document reports and can correct only unconfirmed nursing entries. Clinicians alone record conditions, confirm/refute facts or correct clinical confirmations. Nursing statements cannot overwrite clinician evidence. Credential issuer ceilings and local privilege approval remain prerequisites for real staff.

## Evidence, corrections and review

Facts are append-only. A correction names the current predecessor, carries a mandatory reason, and preserves its root. Patient serialization plus a unique successor and root revision constraint prevent branched corrections. Entered-in-error appends a tombstone with the original content retained, rather than deleting evidence. Cross-patient links are rejected and database composite foreign keys preserve facility/patient/visit/author context.

Each section has an explicit per-visit review: reviewed list, no current items reported, or unable to review. Reviews record the exact displayed head IDs/hash, source, author/role and time. A list changing between display and confirmation fails with a conflict; a later fact change makes the review stale. A negative statement is rejected while an applicable current fact remains. Nursing review remains labeled reported, not clinician-confirmed. Review is evidence of a human workflow, not automated clinical validation or a signed prescription.

Every fact or review increments the patient chart revision, invalidating previously frozen note reviews. Receipts are exactly retryable only with live authority, eligibility and visit access. Audit, receipt and minimal outbox envelope commit with the effect. PostgreSQL denies update/delete/truncate of these evidence tables. Current summaries are bounded at 500 heads per section and fail explicitly if exceeded; correction histories are cursor-paginated. Large-chart qualification and the existing visit projection's pagination remain later work.

## Acceptance scope

Exercise all four fact types, reported versus confirmed data, explicit negatives, cross-visit continuity without old-note disclosure, correction history, stale/branched corrections, stale review and signing context, service/role/privilege revocation, receipt replay, immutable PostgreSQL evidence and populated schema upgrade. Staff UI must show source, certainty, status and review freshness; a failed/uncertain command keeps its original key/body for retry.

Hosted/device/browser and institutional clinical-policy acceptance remain separate gates. Existing patients and original notes survive migration; HMS/PMS ownership is unchanged. No new integration, payment provider, clinical decision support, terminology approval or external notification is introduced by this increment.
