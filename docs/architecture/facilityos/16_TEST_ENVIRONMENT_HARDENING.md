# Test-environment hardening implementation contract

2026-10-06 · Stage A of the [completion plan](15_COMPLETION_PLAN.md) · F05/F06/F07/F18/F46.

Four small increments that close gaps in what is already built. Each is committed on its own. This is an engineering contract, not a clinical release.

## A1 — Worker heartbeat

Duty expiry, escalation of overdue work and second-level raising all run in the worker. Before this increment a stopped worker stopped all three with no sign anywhere.

The worker now records a heartbeat for each clinical authority after all its timers have run for that authority. A heartbeat is missing or stale when none was recorded in the last 120 seconds; the worker normally records one about every second. The 120 seconds is an engineering value, not a clinical one.

| Who | What they see when timers are not running |
| --- | --- |
| Nurses and clinicians | A warning at the top of the service inbox: newly overdue work is not being added; check the queue and open work directly |
| Administrators and credential reviewers | A warning above the escalation counts: duty expiry and escalation have stopped |
| Monitoring | `GET /workerz` returns 503 `{"status": "stale"}`; 200 `{"status": "ok"}` otherwise |

`/workerz` needs no sign-in and reveals nothing but that status. It is separate from `/readyz` on purpose: a stopped worker must raise an alarm, not take the API out of service. A worker that has never run is reported as not running.

The service inbox no longer says "Nothing is overdue" while timers are stopped.

Tenant migration `fos_tenant_0010` adds the heartbeat table. It holds operational state only.

**Limits:** the heartbeat shows the timer loop ran, not that event publication works; outbox lag is not reported yet. Nothing restarts the worker. Staff see the warning when the workspace loads or reloads.

## A2 — Link-code attempt limit

The account-holder route that confirms a MedAPP link code accepted unlimited guesses from any signed-in account. One account may now make **five confirmation attempts in fifteen minutes**. Each attempt is counted before any code is looked up, so parallel guesses all count. Further attempts return 429 `link_attempts_exceeded`, including an attempt with the correct code. A successful confirmation clears that account's count. The numbers are engineering values.

The count is kept per account in the control store, not in any clinical database. Control migration `fos_control_0002` adds its table, and readiness requires that head.

**Limits:** the limit is per account, not per network address or per code; many accounts can still each try five times against a 10-character code that lives 15 minutes. There is no limit at the gateway. A patient who mistypes five times waits out the window; staff cannot reset it.

## A3 — Result amendment screen

Amending a released laboratory result was possible only through the API. The laboratory workspace now has a **Reported** view next to the worklist.

`GET /laboratory/reported` lists the orders the member's laboratory service has reported, newest first with cursor paging, each with the laboratory's own latest result and any amendment in preparation. It needs `lab.read` and, like the worklist, shows the patient's identity and no chart content.

From a reported order the laboratory starts an amendment from the released values, must give a reason, and saves it for verification. Verifying releases the amended version. The rules are unchanged from the [laboratory contract](14_ORDERS_AND_LABORATORY_RESULTS.md): the earlier version stays on record, the clinician's review reopens, and an earlier acknowledgement does not cover the amendment.

**Limits:** the Reported view has no search by patient or date; the laboratory pages back to an older result. An amendment in preparation is edited only through the API once saved.

## A4 — Demographic correction

A registered name, date of birth, sex or identity certainty could not be corrected. Registration staff can now correct them on a patient's record with a mandatory reason.

- Each correction appends an immutable change record holding the values before and after, the reason, who made it and when. PostgreSQL rejects update, delete and truncate on it. The identity panel lists the history.
- The MRN is an identifier and is not editable here; identifiers have their own retire-and-add history.
- A correction that changes nothing is refused.
- Corrected details are compared with other records again. A record that now matches opens an identity review with the correction's reason; nothing is merged automatically.
- Search uses the corrected name at once. Signed notes are not changed: they refer to the patient record, not to a copy of the name.

`POST /patients/{id}/demographics` with the patient's `If-Match`; `patient.correct` is a registrar action. `GET /patients/{id}/identity` adds `changes`. Tenant migration `fos_tenant_0011` adds the history table.

**Limits:** the same person who registered a record can correct it; no second check is enforced. A corrected name is not pushed to a linked MedAPP account, and a printed or exported document made earlier keeps the old name. There is no correction of a visit's reason or arrival mode.
