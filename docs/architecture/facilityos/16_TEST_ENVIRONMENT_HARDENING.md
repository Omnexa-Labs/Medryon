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
