Current ownership: see [the independent-product decision](../0001_INDEPENDENT_PRODUCT.txt) and [the extraction status](../../extraction/IMPLEMENTATION_STATUS.txt). The embedded-platform baseline below is preserved historical design evidence.

# FacilityOS design baseline

**Prepared 2026-10-04 at the owner's request, before building FacilityOS.** Main repository checkout; no elm/oak worktree. This package is the normative FacilityOS design baseline where the three original blueprints disagree. It is a target design, not implementation or clinical deployment approval.

## Read in order

| Document | Purpose |
| --- | --- |
| [1. Reconciled specification](01_RECONCILED_SPECIFICATION.md) | One product contract; 30 reconciliation decisions; 46 requirement families; 18 invariants; separate release profiles; qualified HMS/PMS adoption |
| [2. System architecture](02_SYSTEM_ARCHITECTURE.md) | Service/trust boundaries, authority/data model, transactions, care/pharmacy/result/transfer/AI/offline flows, operational budgets and advanced pack contracts |
| [3. Decisions and tradeoffs](03_DECISIONS_AND_TRADEOFFS.md) | 30 selected architecture decisions with justification, alternatives, costs and reopening triggers |
| [4. Contracts and state machines](04_CONTRACTS_AND_STATE_MACHINES.md) | Target DTO/route/receipt/event shapes, transition guards, signing and external supply/transfer protocols |
| [5. Validation and migration](05_VALIDATION_AND_MIGRATION.md) | Failure walkthroughs, 30 acceptance gates, test evidence limits, data/capability cutover and HMS/PMS retirement |
| [6. Implementation ledger](06_IMPLEMENTATION_STATUS.md) | All implementation increments from the outpatient core to orders and laboratory, complete requirement-family status and verification limits |
| [7. Workforce administration](07_WORKFORCE_ADMINISTRATION.md) | Implemented onboarding, eligibility review, privileges, duty, revocation and accepted service coverage |
| [8. Structured outpatient chart](08_STRUCTURED_OUTPATIENT_CHART.md) | Typed chart facts, correction evidence, exact reconciliation reviews and longitudinal access boundaries |
| [9. Front door, identity and triage](09_FRONT_DOOR_IDENTITY_AND_TRIAGE.md) | Duplicate candidates and identity reviews, identifiers, arrival queue, claim and manual triage evidence |
| [10. Escalation and history paging](10_ESCALATION_AND_HISTORY_PAGING.md) | Durable escalation of overdue waiting and follow-up work, service inbox, and paged chart, visit and roster reads |
| [11. Identity merge and account link](11_IDENTITY_MERGE_AND_ACCOUNT_LINK.md) | Merged and split chart views without moving evidence; holder-confirmed MedAPP account link |
| [12. Appointments, capacity and routing](12_APPOINTMENTS_CAPACITY_AND_ROUTING.md) | Clinic sessions, appointments and check-in, service and clinician capacity, routing between services |
| [13. Escalation levels and notifications](13_ESCALATION_LEVELS_AND_NOTIFICATIONS.md) | Raising unacknowledged escalations to a service lead; in-app notices without patient content |
| [14. Orders and laboratory results](14_ORDERS_AND_LABORATORY_RESULTS.md) | Laboratory orders, specimens, verified immutable results and owned result review with critical escalation |
| [15. Completion plan](15_COMPLETION_PLAN.md) | The implementer's ordered plan to an engineering candidate for the outpatient clinic profile, with open owner decisions |
| [16. Test-environment hardening](16_TEST_ENVIRONMENT_HARDENING.md) | Stage A: worker heartbeat, link-code attempt limit, result amendment screen, demographic correction |
| [17. Prescribing](17_PRESCRIBING.md) | Stage B: structured prescriptions, frozen safety review, institutional issue, withdraw and replace |

The reconciled document and [complete source traceability](SOURCE_TRACEABILITY.json) were committed as `3c8d0ad` **before** architecture work. All **372 numbered sections** of the three source documents map to requirements. [Architecture coverage](ARCHITECTURE_COVERAGE.json) links all 46 requirement families to design sections, decisions and validation gates. Neither matrix is an implementation completeness claim.

## Selected direction

New cohesive FacilityOS clinical core and staff workspace inside the existing MedAPP service platform; database per clinical tenant and explicit regional placement; global practitioner identity and controlled local-patient linking; separate Visit/Encounter/service work and responsibility scopes; local transactions for native clinical/pharmacy invariants; durable commands/outbox/inbox/timers; qualified external owner contracts; governed existing Agent Runtime/MIL; explicit cloud and enrolled edge authority profiles.

Useful PMS purchasing/stock/POS/corrections and EHR prescribing/handoff behaviors are adoption candidates after clinical qualification. Replace the flat HMS clinical model. Retire our standalone HMS/PMS per facility after accepted parity and reconciled data/operations. Mature external partners can stay on their systems.

Initial planning profile: Ghana outpatient clinic and qualified pharmacy, with a practitioner manual-care slice first. Rural-hospital/inpatient/eMAR and specialized hospital services have additional gates. First pilot, approved clinical/legal policies, partners/providers, region/hardware and actual acceptance remain external inputs. No production cluster or physical device was used to prove this design.

## Relationship to existing documentation

- [ADR 0028](../../adr/0028-facilityos-reconciled-system-design.md) records this baseline and supersedes conflicting proposed facility-product ADR 0021 choices.
- [Three source blueprints](../../advance_docs/README.md) remain unchanged as historical inputs; their “canonical” headers do not override this reconciliation.
- [Current HMS/PMS functional assessment](../../audits/2026-10-04-facilityos-functional-assessment.md) supplies implementation evidence and five reproduced defect expectations.
- [Agent platform architecture](../MEDAPP_AGENT_PLATFORM_ARCHITECTURE.md) and [ADR 0027](../../adr/0027-live-family-care-authority.md) continue to own agent/MIL and patient/delegated-care semantics.

Amend requirement, decision, contract and gate mappings together when changing the design. Implement only after the intended slice and its safety/authority semantics are concrete and reviewed.

## Verify the documentation

From the repository root, run `python3 docs/architecture/facilityos/verify_design.py` (Python 3.10+). The [verifier](verify_design.py) checks the frozen input/specification hashes, numbered sections, requirement/decision/gate coverage, local links and Markdown diagram fences. It does not test application behavior, validate legal/clinical policy or render Mermaid. Intentional baseline amendments must update the corresponding snapshot/coverage records.
