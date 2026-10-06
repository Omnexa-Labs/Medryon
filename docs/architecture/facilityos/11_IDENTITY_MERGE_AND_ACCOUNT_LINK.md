# Identity merge, split and MedAPP account link implementation contract

2026-10-06 · Increment `identity_merge_link_v1` · F06/F07/F12/F13.

This additive contract implements part of the [reconciled specification](01_RECONCILED_SPECIFICATION.md); it does not change its frozen baseline or qualify a clinical release. It replaces the "charts are not merged" rule of the [front-door contract](09_FRONT_DOOR_IDENTITY_AND_TRIAGE.md).

## Merge and split

A registrar's **same person** decision on an identity review now merges the chart view of the two records. A reopened decision splits it again.

**No evidence moves.** Every fact, visit, note and receipt stays on the record it was written on. The merge is a combined read:

- The structured summary (allergies, medications, history, conditions) of any record in the group shows the current facts of every record in the group. A fact from another record carries that record's MRN.
- A care relationship with any record of the person gives access to that combined structured summary and its correction history. It gives no access to the other record's visits, notes, observations or orders.
- A section review hashes the combined facts. A new fact on either record makes the other record's review stale, and "no current items reported" is refused while any record holds a current fact.
- A merge, a split, or a fact on any record of the group invalidates an outstanding frozen note review on every record of the group.
- A fact is corrected only from a visit on its own record. From the other record a clinician can add a separate statement; both stay visible.
- The retired record still takes no new visits or appointments.

Merges chain: if A is merged into B and B into C, all three are one person. A group is limited to 10 records; beyond that commands fail with `identity_group_too_large`.

Commands lock every record of the group in one order, so a concurrent merge or split cannot change the combined facts under a review or signature. If the group changes while a command waits, it fails with `identity_changed` and is retried by the user.

**The decision is made by registration staff, not a clinician, and it changes what clinicians see.** A wrong merge shows one person's allergies and medications on another person's chart until it is reopened. The MRN label on each foreign fact and the identity notice are the safeguards; an institution may want a second reviewer, which is not enforced.

## MedAPP account link

A local record can be linked to a MedAPP account. The link stores which account it is. **It imports nothing, discloses nothing and grants no access in either direction.** It exists so that later, separately authorized disclosure has a confirmed destination.

The account is named only by its holder:

1. A registrar requests a link on the patient's record. The response shows a 10-character code once. It is valid for 15 minutes and for one use. Only its hash is stored, and a replayed request does not return it.
2. The patient, signed in to MedAPP, submits the code. The link becomes active for the account of that session. Staff never type or see an account identity.
3. A registrar can end a pending or active link with a reason. The account holder can list and revoke their own links. Ending keeps the history.

One record has at most one current link. One account maps to at most one record per facility; a second confirmation is refused with `account_already_linked`, because it means the facility holds duplicate records to resolve first. Linking is refused on a retired duplicate record.

The account-holder routes authenticate the platform token only. They return the facility name and link status, never record content. They search each operator-configured clinical authority for the code or the account, as context discovery already does.

**There is no MedAPP app screen for entering the code.** The account-holder routes exist and are tested; the patient-facing client is not built. Dependants linked through a guardian's account are not handled.

## Access decision

| Action | Registrar | Clinical roles | Account holder |
| --- | --- | --- | --- |
| Decide, reopen identity review (merge, split) | Yes | No | No |
| Request or end a link | Yes | No | No |
| Confirm a link by code, list and revoke own links | No | No | Own account only |
| Read combined structured facts | No | With care on any record of the person | No |

`link.request` and `link.end` are registrar actions and need no clinical privilege.

## Routes

`POST /patients/{id}/medapp-link`, `POST /patient-links/{id}/end`, and for the account holder `POST /me/links/confirm`, `GET /me/links`, `POST /me/links/{id}/revoke`. `GET /patients/{id}/identity` adds the link history without the code hash or account identity. Structured chart items add `origin_mrn`. The staff workspace allowlist exposes the staff routes only.

## Migration

Tenant head `fos_tenant_0006` adds the link table. Merge and split need no schema change. Existing duplicate decisions made under the earlier rule become merged views when this version is deployed.

## Known limits

- Demographic correction with history was added by [stage A4](16_TEST_ENVIRONMENT_HARDENING.md), and a per-account limit on code attempts by stage A2.
- Visits and narrative notes of a merged record stay separate. There is no combined visit timeline.
- A fact on a merged record cannot be superseded from the other record.
- The account link is not verified against a MedAPP patient profile beyond the holder's authenticated session.
- Finding a code or an account scans every configured clinical authority.

## Acceptance scope

Exercise merge and split of the view, foreign-fact labelling, combined review hashes and staleness, signing invalidation, no note access through a merge, chained groups, one-time code disclosure, wrong and reused codes, expiry, a second record for one account, staff end and holder revoke, and role denials. G03 is not passed: demographic correction, dependants and the patient-facing client remain open.
