# Orders and laboratory results implementation contract

2026-10-06 · Increment `orders_laboratory_v1` · F04/F07/F11/F14/F18/F21/F25.

This additive contract implements part of the [reconciled specification](01_RECONCILED_SPECIFICATION.md); it does not change its frozen baseline or qualify a clinical release. It is the first part of item 3 in the [implementation ledger](06_IMPLEMENTATION_STATUS.md) order.

## Scope

One order category is implemented: **laboratory**. Medication, imaging, procedure, consult, referral, diet and nursing orders are not. There is no order set, pathway, test catalogue or terminology; a test is named in text with an optional unvalidated code.

A new role, `lab_technician`, is a clinical role: it needs reviewed credentials, approved privileges and duty like nurses and clinicians.

## Order

The responsible clinician of an active visit orders a test, naming the specimen, a priority (routine, urgent, immediate), the performing laboratory service and an optional note. The order records patient, visit, optional own encounter, requester and service.

| Status | Meaning |
| --- | --- |
| `requested` | Awaiting a specimen |
| `collected` | Specimen taken, not yet at the laboratory |
| `in_progress` | Laboratory has received the specimen |
| `reported` | A verified result exists |
| `cancelled` | Cancelled by its owner with a reason |

The owner can cancel while the order is requested or collected. Once the laboratory has received the specimen, the order cannot be cancelled from the clinical side.

Each order has an **owner**, initially the requester. Ownership moves only with accepted responsibility: an accepted handoff or accepted service coverage carries the member's pending orders and unreviewed results with it. An owner keeps access to that visit's chart while an order or result review is open, as with open tasks, and loses it when the last one closes.

## Specimen

A nurse of the visit's service, the responsible clinician or a laboratory member collects the specimen. **The collector types the patient's name and MRN as confirmed with the patient.** If either differs from the order's patient, the specimen is refused with `patient_identity_mismatch` and nothing is recorded. This is a typed two-identifier check, not a wristband or barcode scan.

Collection issues an accession number. The laboratory receives the specimen by typing the accession from the label; a different number is refused. The laboratory can reject a specimen with a reason before values are entered. The order returns to `requested`, the owner is notified, and the rejected specimen is kept.

## Report and verification

The laboratory enters values for a received specimen: test, value, unit, reference range and the professional's own assessment of each value as within range, abnormal, critical or not assessed. This working entry is editable and is **not visible to clinicians**.

Verification releases it. In one transaction it creates an immutable result version, marks the order reported, creates the result review for the owner, raises any critical escalation and writes the notices. A broker outage cannot separate a verified result from its owner.

- **No value is interpreted by the software.** There is no reference-range engine and no critical threshold. A result is critical because a laboratory professional marked a value critical. The institution must approve that practice or supply reviewed rules before clinical use.
- The same person may enter and verify. The result records it and the clinician sees "entered and verified by the same person". Independent verification is not enforced.
- An **amendment** is a new entry with a mandatory reason on a reported order, verified into a new version. Earlier versions stay visible, marked as replaced. PostgreSQL rejects update, delete and truncate on results.

## Result review

Every verified version carries one review, owned by a named clinician: the current holder of the visit's responsibility in the requesting service, or the order's owner.

| Status | Meaning |
| --- | --- |
| `open` | Not yet acknowledged |
| `acknowledged` | The owner has seen it; a decision is still owed |
| `resolved` | Closed with action taken, or no action needed, and the evidence or reason |
| `superseded` | An amendment replaced the version before it was resolved |

Acknowledging is not closing. Resolution always needs text: what was done, or why nothing was needed. An amendment creates a new review even if the earlier one was resolved, and an earlier acknowledgement does not cover it.

**Escalation of unanswered results:**

- A **critical** result is raised to the requesting service's inbox in the verifying transaction, and on-duty staff of that service are notified. This is not a time limit; critical results are always raised.
- A **non-critical** result is raised only after the minutes an administrator sets on the requesting service. None is set by default.
- The inbox shows that a result waits, whether it is critical, the MRN and the owner. It never shows the values.
- While that escalation is open, an eligible clinician of the service with `result.take` can take over the review. They become its owner and gain access to that visit's chart until the review closes. Without an open escalation a result belongs to its owner alone.
- Acknowledgement, resolution or amendment resolves the escalation. Second-level raising applies as for other escalations.

## Access decision

| Action | Clinician | Nurse | Laboratory | Registrar |
| --- | --- | --- | --- | --- |
| Order, cancel own order | Responsible for the visit | No | No | No |
| Collect a specimen | Responsible for the visit | Visit's service, open visit | Performing service | No |
| Receive, reject, enter, edit, verify | No | No | Performing service | No |
| Laboratory worklist | No | No | Own service | No |
| See orders, specimens and verified results in the chart | With chart access | With chart access | No | No |
| Acknowledge, resolve a review | Owner only | No | No | No |
| Take over an escalated review | Same service | No | No | No |

The laboratory worklist shows the order with the patient's name, MRN, date of birth and sex. The laboratory has no access to the chart, the patient directory or the queue.

New privileges: `order.create`, `order.cancel`, `result.acknowledge`, `result.resolve`, `result.take` for clinicians; `specimen.collect` for clinicians, nurses and the laboratory; `lab.read`, `specimen.receive`, `specimen.reject`, `result.record`, `result.update`, `result.verify` for the laboratory. **Migration grants none.**

## Routes

`POST /visits/{id}/orders`, `POST /orders/{id}/cancel`, `POST /orders/{id}/specimens`, `POST /specimens/{id}/receive`, `/reject`, `GET /laboratory/worklist`, `POST /orders/{id}/reports`, `PATCH /laboratory/reports/{id}`, `POST /laboratory/reports/{id}/verify`, `GET /result-reviews`, `POST /result-reviews/{id}/acknowledge`, `/resolve`, `/take`. The chart adds `orders`, `specimens`, `results` and `result_reviews` for the selected visit. Service create and update accept `result_limit_minutes`.

## Migration

Tenant head `fos_tenant_0009` adds the order, specimen, report, result and review tables and the service setting. Results are frozen in PostgreSQL. The existing HMS laboratory screen and the platform laboratory service are unchanged and not connected.

## Known limits

- Amendment is done from the laboratory's Reported view, added by [stage A3](16_TEST_ENVIRONMENT_HARDENING.md). It has no search.
- One usable specimen and one result series per order. No panels with separately reported components, no aliquots.
- No test catalogue, units validation, reference ranges by age or sex, or delta checks.
- No instrument, external laboratory or LIS connection, and no document attachments.
- No specimen transport, storage or lost-specimen state.
- Results are not disclosed to MedAPP or the patient.
- The laboratory cannot stop an order after receipt except by rejecting the specimen.

## Acceptance scope

Exercise order rules and role denials, wrong-patient collection, wrong-label receipt, rejection and recollection, hidden working entries, verification with its review and notices, immutability, acknowledgement and both resolutions, critical escalation without values, take-over only when escalated and its access, amendment of open and resolved reviews, timed escalation of a non-critical result, service limits, ownership through handoff, and a populated schema upgrade. G10 is not passed: reviewed units and thresholds, external laboratories and outage acceptance remain open.
