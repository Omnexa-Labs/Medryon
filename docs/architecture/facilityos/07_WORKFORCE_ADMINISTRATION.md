# Facility and workforce administration increment

2026-10-05. Extends the frozen FacilityOS architecture; this is an engineering implementation contract, not an institutional approval.

## Scope and authority

The tenant owns facility details, units, services, invitations, local privileges, duty and membership lifecycle. The platform owns authentication. Canonical practitioner identity and credentials remain owned by the Provider Network. A configured eligibility issuer signs a bounded assertion; an independent local credential reviewer records the evidence reference and decision. Local administrators cannot mint that assertion or approve their own clinical identity. Provider Network publication/certification is a separate integration gate.

An operator provisions the database/authority and initial administrator using a repeatable CLI. Subsequent facility configuration and staff onboarding use authenticated administration workflows. Invitations bind an existing platform account subject, facility, role and service; no email is sent by this increment. Invitees explicitly accept in their own authenticated session. Context grants are a disposable projection discovered from server-configured tenants, never from a caller-supplied database URL. The clinical tenant remains the authority after control-store interruption or retry.

## State and concurrency

Membership states: invited → active or declined; active ↔ leave/suspended; active/leave/suspended → terminated. Termination is final. Clinical activation and on-duty eligibility are separate: accepted invitations start off duty without clinical privileges. Credential review cannot grant local privileges. Duty has an explicit end and cannot outlive credential eligibility. Every change is versioned and has an immutable receipt/audit/event. Self-administration of roles, eligibility, privileges or suspension is denied by platform subject, including across different memberships. An administrator cannot remove the last active administrator.

Clinical commands and reads take a shared facility configuration lock before membership/patient locks. Administration takes the exclusive lock in the same order. This establishes a local revocation linearization point and protects against late assignments to removed staff. It does not promise instantaneous upstream revocation before signed evidence expires.

Suspension, termination, leave, off-duty transitions and privilege reductions revoke affected local access and retain open-work accountability in a service coverage case in the same transaction. Eligible same-service clinicians explicitly accept coverage. Acceptance transfers open scope/tasks, retains original unsigned drafts as interrupted evidence and requires successor-authored documentation before disposition. Administrative coverage views contain counts and references, not chart contents. Existing signed evidence is never rewritten.

## Qualification

Exercise invitation subject binding/expiry/replay, independent review and signed assertion bindings/version/expiry, privilege ceilings, off-duty selection, suspension of existing sessions and receipts, open-work continuity, stale versions, cross-facility denial, last-admin protection, actual migration upgrade and concurrent revocation. Verify the staff administration and invitation UI through components and BFF tests. Browser verification remains pending the saved local-origin permission setting; hosted identity, issuer and institutional acceptance remain separate gates.


## Implementation and operating prerequisites

The backend uses `domain/administration.py`, application workflows/ports, independent API DTO/routes, persistence adapters and a pinned-issuer verifier. The staff workspace keeps configuration, workforce, invitation onboarding and coverage components separate from the session/BFF and clinical features. Dependency direction remains tested.

Clinical migration `fos_tenant_0002` follows `fos_tenant_0001`. It preserves existing memberships/services, marks previously inactive memberships suspended and creates imported configuration for operator review. Credential-review snapshots are append-only at the database boundary. The control migration stays `fos_control_0001`. Runtime readiness requires the new clinical head; automatic tenant migration remains disabled. Run explicit backup/upgrade procedures from the [backend README](../../../backend/services/facilityos_service/README.md).

Provisioning uses the authenticated platform's existing account IDs. Database creation, initial administrator nomination, regional placement, approved issuer public keys/freshness policy and institution signing approval are operator responsibilities. The [backend environment example](../../../backend/services/facilityos_service/.env.example) documents the eligibility configuration. No payment, external message or production deployment was performed.

Review snapshots retain the signed claim values, issuer/key ID, sequence, expiry and hash; the private evidence reference must resolve to the institution's retained source evidence. This increment does not implement the Provider Network issuer or a credential-document upload repository. Upstream suspension is bounded by delivery/assertion expiry, whereas local suspension takes effect at the facility lock's serialization point.

Worker duty expiry is independent of RabbitMQ delivery. The API rejects expired professional access even before a sweep creates the coverage case. Coverage deliberately retains unsigned originals and requires fresh successor-authored documentation; it cannot turn an interrupted draft into another person's signed note. Staff removal does not erase historical signed records.

## Remaining scope

Deep organizational trees, CareNode capacity/hours, bulk onboarding, readiness simulations, canonical practitioner identity, provider publication and online global revocation, recurring/on-call scheduling, structural/operational/patient teams, advanced escalation, durable browser command recovery and representative-load/restore/device/clinical acceptance remain open. This milestone does not close F02–F05 or any full release profile. The [coverage ledger](06_IMPLEMENTATION_STATUS.md) remains the source for requirement status.
