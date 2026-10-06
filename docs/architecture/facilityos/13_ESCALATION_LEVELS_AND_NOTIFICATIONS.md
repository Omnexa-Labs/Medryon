# Second-level escalation and notifications implementation contract

2026-10-06 · Increment `escalation_levels_notifications_v1` · F05/F07/F21.

This additive contract extends the [escalation contract](10_ESCALATION_AND_HISTORY_PAGING.md); it does not change the frozen baseline or qualify a clinical release.

## Second level

An administrator can set, per service, a **service lead** (an active clinician of that service) and a number of **minutes**. Neither is set by default or by the migration, and nothing is raised until the minutes are set.

When an open escalation has not been acknowledged within those minutes, the worker raises it to level two:

- With a lead who is an active member of the service, the escalation records that it was raised to them and they receive a notice.
- Without one, it is recorded as raised with no destination, and every active administrator receives a notice. Administration sees the count; the notice carries no patient detail.

Raising moves no responsibility and grants no access. The lead acknowledges through the same service inbox as everyone else. Acknowledgement before the time prevents the raise. There are two levels only.

A routed visit's escalation restarts at level one in the receiving service.

## Notifications

A notification is a durable pointer for one member: a category, a service and a reference. **It contains no patient name, MRN or clinical content.** The workspace turns the category into a sentence.

| Category | Sent to |
| --- | --- |
| `escalation_opened` | On-duty nurses and clinicians of the service (at most 50), and the owner of an overdue task or result |
| `escalation_raised` | The service lead |
| `escalation_unrouted` | Active administrators |
| `critical_result` | On-duty nurses and clinicians of the requesting service, and the result's owner |
| `result_ready` | The result's owner |
| `specimen_rejected` | The order's owner |

Notices are written in the same transaction as the event that causes them. One member receives one notice per category and source, however often a timer retries.

A member reads their own notices with an active membership alone: no clinical privilege, duty or eligibility is needed, so an off-duty owner still learns of their overdue work. A member cannot read or mark another member's notice.

**Reading a notice acknowledges nothing.** The escalation or result review stays open until it is acknowledged or resolved in its own workflow.

The staff workspace polls unread notices every 60 seconds and shows the count.

**Nothing leaves the facility service.** There is no push, SMS, email or call. The existing outbox event for an opened or raised escalation is available to a future notification consumer; none is connected. A member who is not looking at the workspace is not reached.

## Routes

`GET /notifications?unread=&after=&limit=` and `POST /notifications/{id}/read`. Service create and update accept `escalation_lead_id` and `escalation_after_minutes`; update requires both, as null or a value. The administration summary adds `raised` and `unrouted` per service, and inbox items add `level` and the lead's name.

## Migration

Tenant head `fos_tenant_0008` adds the notification table, the escalation level columns and the two service settings.

## Known limits

- Two levels; no on-call rota, no time-of-day lead and no escalation beyond the lead.
- No outbound delivery and no fallback contact procedure.
- A lead on leave is skipped only if their membership is inactive; an off-duty lead still receives the notice.
- Notices are not removed when the underlying work is resolved; they are marked read by the member.
- A stopped worker raises nothing. Since [stage A1](16_TEST_ENVIRONMENT_HARDENING.md) it is shown to staff, administration and monitoring.

## Acceptance scope

Exercise notices to on-duty staff and owners, no patient content, own-notice access off duty, read without acknowledgement, raise only after the configured time, no raise after acknowledgement, raise to a lead and to administration, single raise under retry, and resolution after raise. Run the worker with the broker unreachable.
