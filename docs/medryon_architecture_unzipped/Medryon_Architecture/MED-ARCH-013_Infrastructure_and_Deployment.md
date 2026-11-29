# MED-ARCH-013 — Infrastructure and Deployment

**Organization:** Omnexa Labs  
**Platform:** Medryon  
**Version:** 0.1 — proposed  
**Dependencies:** MED-ARCH-003, MED-ARCH-008, MED-ARCH-012

## 1. Scope and authority

Implement the infrastructure and deployment workstream as a bounded capability. The requirements below are target contracts, not claims about existing FacilityOS code or clinical certification. Inspect existing interfaces before implementation. Clinical kernel remains the sole authority for signed clinical transactions; research, AI and simulation outputs are not observed clinical facts.

## 2. Capability requirements and acceptance tests

### 013-R01 — Topology

**Implementation:** Start with modular Rust services and PostgreSQL; isolate AI/science workers; support cloud, private and hybrid deployment.

**Acceptance:** Clinical core remains available when GPU pool is removed.

### 013-R02 — Environment

**Implementation:** Separate dev, staging and production accounts, keys and datasets; infrastructure as code and immutable images.

**Acceptance:** Production deploy rejects unsigned image and development credentials.

### 013-R03 — Networking

**Implementation:** Private databases, ingress gateway, network policies, restricted egress and service identity.

**Acceptance:** Research namespace cannot connect to clinical database.

### 013-R04 — Storage

**Implementation:** PostgreSQL backups and point-in-time recovery, encrypted object storage, versioned manifests and retention policies.

**Acceptance:** Restore drill verifies database and referenced artifacts at consistent checkpoint.

### 013-R05 — Messaging

**Implementation:** Transactional outbox with durable broker, consumer deduplication and replay; use Kafka only where throughput justifies it.

**Acceptance:** Broker outage preserves committed clinical events for later delivery.

### 013-R06 — Edge

**Implementation:** Local facility continuity mode with encrypted queue, explicit sync state and conflict review; no unsafe automatic merge.

**Acceptance:** Network partition retains local authorized actions and reconciles duplicates.

### 013-R07 — Scaling

**Implementation:** Separate CPU, GPU and HPC queues; resource quotas and clinical priority; benchmark before selecting autoscaling thresholds.

**Acceptance:** Research saturation does not violate clinical latency budget.

### 013-R08 — Observability

**Implementation:** OpenTelemetry traces, redacted logs, metrics and alert ownership; no PHI in labels.

**Acceptance:** Synthetic patient identifier absent from exported telemetry.

### 013-R09 — Disaster recovery

**Implementation:** Define site-specific RPO/RTO, failover authority, restore procedures and drills; prevent dual writers.

**Acceptance:** Failover fencing prevents concurrent primary writes.

## 3. Integration and persistence contract

Use the existing clinical kernel identity, policy and audit interfaces; do not create a second patient registry. The proposed module name is `platform`; adapt to actual repository conventions. Each capability above must expose a typed application interface with explicit input validation, authorization, outcome and provenance. Persist module-owned records only; reference clinical aggregates by opaque ID and version. Where a durable operation is needed, use the following logical record (not a mandatory universal database table):

```text
operation_id: UUID
tenant_id: UUID
capability: string
actor_id: UUID
purpose: string
input_manifest_digest: string
policy_version: string
status: pending | running | succeeded | failed | cancelled
created_at: UTC timestamp
completed_at: UTC timestamp?
output_reference: string?
error_code: string?
```

For synchronous operations use a typed response instead of a job record. For immutable artifacts record content digest, schema version, source references and retention classification. Never include raw patient data in event headers or logs. Clinical commands must go through MED-ARCH-003, and async operations must follow MED-ARCH-028.

## 4. Failure and security behavior

Deny missing or expired authorization; fail closed for cross-tenant access. Distinguish validation errors, policy denial, version conflict, transient dependency failure and permanent failure. Retry only transient failures with bounded backoff and idempotency. Preserve original inputs and audit outcomes subject to retention policy. Do not mark an operation successful until its required output is durable and verified. Maintain clinical continuity when this module is unavailable.

## 5. Implementation sequence

1. Inspect legacy code and identify existing owners, interfaces and migration constraints. Record gaps in an ADR.
2. Define typed contracts and synthetic fixtures for the requirements above; write failing acceptance tests first.
3. Implement the smallest vertical slice, including authorization, persistence and audit.
4. Add remaining capabilities in dependency order, with contract tests and fault injection.
5. Integrate UI or operational controls where applicable; verify accessibility and error states.
6. Run security, integration and applicable scientific/clinical validation gates before activation.

## 6. Release checklist

- [ ] 013-R01: Topology acceptance evidence attached.
- [ ] 013-R02: Environment acceptance evidence attached.
- [ ] 013-R03: Networking acceptance evidence attached.
- [ ] 013-R04: Storage acceptance evidence attached.
- [ ] 013-R05: Messaging acceptance evidence attached.
- [ ] 013-R06: Edge acceptance evidence attached.
- [ ] 013-R07: Scaling acceptance evidence attached.
- [ ] 013-R08: Observability acceptance evidence attached.
- [ ] 013-R09: Disaster recovery acceptance evidence attached.
- [ ] Repository compatibility verified; migration and rollback documented.
- [ ] Security and privacy review completed.
- [ ] Clinical or scientific review completed where applicable; experimental capabilities default off.
- [ ] Operational owner, telemetry and failure runbook assigned.

## 7. Open decisions

Confirm actual repository interfaces, institutional requirements, deployment jurisdiction, licensing, workload sizing and acceptance thresholds with accountable owners. Candidate technologies are not mandatory until an ADR is accepted. Do not use this draft as evidence of regulatory compliance or clinical effectiveness.
