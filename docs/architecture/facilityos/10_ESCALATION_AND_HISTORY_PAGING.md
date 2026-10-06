# Escalation, service inbox and history paging implementation contract

2026-10-05 · Increment `escalation_inbox_paging_v1` · F03/F05/F07/F10/F12/F21/F46.

This additive contract implements part of the [reconciled specification](01_RECONCILED_SPECIFICATION.md); it does not change its frozen baseline or qualify a clinical release. It follows the [front-door increment](09_FRONT_DOOR_IDENTITY_AND_TRIAGE.md) and closes two more parts of item 1 in the [implementation ledger](06_IMPLEMENTATION_STATUS.md) order.

## What escalates

An escalation is a durable record that accountable work is overdue. Two conditions raise one:

| Subject | Overdue when | Resolved when |
| --- | --- | --- |
| Waiting visit | It has waited longer than the limit configured for its service and waiting class | A clinician is assigned or claims it, or it is closed as left unseen or cancelled |
| Required follow-up task | Its own due time has passed and it is not completed | The task is completed |

The waiting class is the triaged category, or `untriaged`, or `emergency` for an untriaged emergency arrival. The clock starts at arrival and is not reset by triage.

**No waiting limit ships with the software.** An administrator sets minutes per class on each service, from 1 to 1440; a class without a limit never escalates. The migration configures none, so waiting escalation starts only after the institution approves and enters its limits. Task escalation needs no configuration because the clinician set the due time. Optional tasks do not escalate.

Each subject escalates once. The record then carries its acknowledgement and resolution; a resolved subject is not raised again.

## Durability

The worker sweeps for overdue subjects independently of event delivery, so escalation continues while the broker is unreachable. Candidates are selected in bounded batches. Each one is rechecked under the patient lock before it is recorded, which serializes it with a concurrent claim, closure or completion. Opening an escalation commits a receipt, audit entry and minimal outbox envelope with the record. Resolution happens inside the transaction of the command that ends the overdue condition, not on a later sweep.

The worker must be running for anything to escalate. A stopped worker is not detected by this increment.

## Service inbox and acknowledgement

Nurses and clinicians with `inbox.read` see the open escalations of their own service, longest overdue first, with cursor pagination. A member with `escalation.acknowledge` records once, with a note, that they have seen an item. **Acknowledgement is not acceptance.** It moves no responsibility, grants no chart access and does not resolve the item; the work stays with its owner and stays in the inbox until it is done. A second acknowledgement is refused.

Administrators and credential reviewers see counts per service: open, not yet acknowledged, and the longest-overdue time. They see no patient or task detail.

## Disclosure

| Item | Shown to service staff |
| --- | --- |
| Waiting visit | Patient name and MRN, category, arrival mode, arrival time and limit: the same projection the service queue already gives them |
| Overdue task | Patient MRN, due time, owner's display name and whether the reader is the owner. No patient name, task text or chart content |

An overdue task is visible to colleagues who do not hold that patient's care scope, so it carries only what is needed to reach the owner. The inbox is not a grant: a colleague still cannot open the chart or complete the task. A member moved to another service loses the inbox items of the previous one, including for replayed acknowledgements.

`inbox.read` and `escalation.acknowledge` are new privileges for clinical roles. **Migration grants neither.** Approve them through the workforce workflow and issuer ceilings.

## History paging

- **Chart:** `GET /patients/{id}/chart` returns the records of one visit: the most recent authorized visit, or the one named by `?visit=`. It also returns the 20 most recent authorized visits, `visits_next_cursor` for older ones and `visit_id` for the selected visit. A selected visit must belong to the patient and be inside the reader's current scope. The longitudinal structured summary and the identity notice are unchanged.
- **Visit history:** `GET /patients/{id}/visits` is now newest first, and `after` is the opaque `next_cursor`.
- **Roster:** `GET /workforce` accepts `service`, `after` and `limit` (default and maximum 100) and returns `next_cursor`. The cursor follows scanned rows, so a page can be short after eligibility filtering.

These are contract changes to three existing routes. The staff workspace is updated to match; no other consumer exists.

## Routes

`GET /service-inbox`, `POST /escalations/{id}/acknowledge` and `GET /administration/escalations`. Service create accepts `waiting_limits`; service update requires it, so approved limits cannot be cleared by omission. Mutations keep the existing idempotency and `If-Match` contract. The staff workspace allowlist exposes exactly these routes.

## Migration

Tenant head `fos_tenant_0005` follows `fos_tenant_0004`. It adds `waiting_limits` to services, the escalation table, and indexes for task due times and recent visits. It rewrites no record, configures no limit and raises no escalation. Readiness requires the new head.

## Known limits

- A second level and in-app notices were added by the [later increment](13_ESCALATION_LEVELS_AND_NOTIFICATIONS.md). Nothing is delivered outside the workspace, and the inbox itself is read when the workspace loads or reloads.
- An overdue task whose owner is suspended or off duty is already retained by a coverage case. The escalation does not reassign it.
- Limits are per service and class only. There is no time-of-day, capacity or population rule.
- Records inside one visit are not paged. Observations, notes and tasks of a single very long visit load together.
- Configuration lists, section summaries and review timelines keep their earlier volume limits.

## Acceptance scope

Exercise no escalation without a limit, each waiting class, the task conditions, a single escalation per subject, receipt and outbox with the record, acknowledgement once and its replay, resolution by claim, closure and completion, service limits on read and acknowledgement, minimal task disclosure, inbox order and pagination, chart selection inside and outside scope, visit and roster paging, and a populated schema upgrade. Run the worker with the broker unreachable.

Hosted, device, browser, load and institutional clinical-policy acceptance remain separate gates. No full gate or release profile is passed by this increment.
