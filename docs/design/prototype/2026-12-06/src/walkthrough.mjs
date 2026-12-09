import { careChange, initialCare } from "./care.mjs";
import { workflows, initialHospital } from "./hospital.mjs";
import { walkthroughPeople } from "./people.mjs";
// Explicit opt-in synthetic fixtures, never an authentication or professional approval path.
export function prepareWalkthrough(organization, oldCare, oldHospital) {
  const org = structuredClone(organization),
    inst = org.institutions[org.selected];
  if (inst.walkthroughPrepared)
    throw Error(
      "This institution already has its walkthrough fixtures. Existing work is preserved.",
    );
  const local = inst.services.filter(
    (s) => s.status === "Active" && s.delivery === "On site",
  );
  const serviceFor = (fn) =>
    local.find((s) =>
      s.name.includes(
        {
          "Analytical work": "Laboratory",
          "Diagnostic reporting": "Imaging",
          "Medicines review": "Pharmacy",
          "Procedural care": "Surgical",
          "Resource coordination": "Resources",
          "Financial operations": "Resources",
          "Governance review": "Safety",
          "Technical operations": "Resources",
          "Scientific work": "Education",
          "Scientific review": "Education",
        }[fn] || "General Medicine",
      ),
    ) || local[0];
  if (!local.length)
    throw Error("Configure at least one active local service first.");
  const assignments = {};
  for (const [staffId, , fn] of walkthroughPeople) {
    const service = serviceFor(fn),
      id = `${inst.id}-${staffId}`;
    assignments[fn] = id;
    const privileges = {};
    for (const [kind, d] of Object.entries(workflows))
      if (Object.values(d.roles).includes(fn))
        privileges[`Workflow: ${kind}`] = {
          action: `Workflow: ${kind}`,
          decision: "Approve with conditions",
          until: "2026-12-31",
          conditions: "Synthetic walkthrough only; no clinical authority",
          evidence: "Explicit design-review fixture",
          reason: "Demonstrate separately reviewed responsibilities",
          reviewer: "Synthetic independent review fixture",
        };
    if (
      [
        "Clinical practice",
        "Nursing care",
        "Supervised contribution",
        "Allied professional care",
      ].includes(fn)
    )
      privileges["Care documentation"] = {
        action: "Care documentation",
        decision: "Approve with conditions",
        until: "2026-12-31",
        conditions: "Synthetic documentation only",
        reviewer: "Synthetic independent review fixture",
      };
    inst.assignments.push({
      id,
      staffId,
      serviceId: service.id,
      function: fn,
      start: "2026-01-01",
      end: "2026-12-31",
      status: "Approved",
      scope: "Explicit synthetic whole-hospital walkthrough duties",
      supervisor:
        fn === "Supervised contribution"
          ? assignments["Clinical practice"]
          : "",
      reason: "User-visible synthetic fixture",
      author: "Walkthrough fixture",
      approvedBy: "Synthetic workforce review fixture",
      privilege:
        privileges["Care documentation"] || Object.values(privileges)[0],
      privileges,
      openWork: 0,
      history: [
        {
          outcome:
            "Synthetic appointment and distinct professional review fixtures prepared",
        },
      ],
    });
  }
  let care = oldCare || initialCare();
  const owner = inst.assignments.find(
    (a) => a.id === assignments["Clinical practice"],
  );
  const event = (e) => {
    care = careChange(care, inst, {
      ...e,
      institutionId: inst.id,
      operationId: `${inst.id}-fixture-${care.history.length}`,
    });
  };
  event({
    type: "ARRIVE",
    actor: "access",
    name: "Synthetic Avery Patient",
    identity: "Reported",
    reason: "Whole-hospital workflow rehearsal; no real clinical information",
    serviceId: owner.serviceId,
    kind: "Clinical care",
  });
  const episodeId = care.episodes.at(-1).id;
  event({
    type: "ALLOCATE",
    actor: "coordinator",
    episodeId,
    assignmentId: owner.id,
    kind: "Accountable owner",
    scope: "Own episode, clinical review and continuing follow-up",
  });
  // Explicit care relationships; service-work recipients receive only their request context.
  for (const fn of ["Nursing care", "Supervised contribution"]) {
    const a = inst.assignments.find((x) => x.id === assignments[fn]);
    a.serviceId = owner.serviceId;
    event({
      type: "ALLOCATE",
      actor: "coordinator",
      episodeId,
      assignmentId: a.id,
      kind: "Contributing professional",
      scope:
        fn === "Nursing care"
          ? "Assigned nursing assessment and administration duties"
          : "Supervised documentation under named clinician",
    });
  }
  inst.walkthroughPrepared = true;
  inst.history.push({
    outcome: "Whole-hospital synthetic fixture prepared explicitly",
    reason: "Separate appointment, privilege and patient-relation examples",
  });
  return {
    organization: org,
    care,
    hospital: oldHospital || initialHospital(),
    episodeId,
  };
}
