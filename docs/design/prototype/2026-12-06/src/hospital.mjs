// Connected synthetic workflow state. No medical advice, signatures, network calls or engine output.
import { appointment, visibleEpisodes } from "./care.mjs";
import { reviewDate } from "./organization.mjs";
const step = (action, role, status, evidence) => ({
  action,
  role,
  status,
  evidence,
});
export const workflows = {
  laboratory: {
    name: "Laboratory investigation",
    views: ["WF10", "WF15", "WF16", "WF18", "WF36", "CF03"],
    patient: true,
    create: "care",
    roles: { care: "Clinical practice", performer: "Analytical work" },
    steps: [
      step(
        "Submit request",
        "care",
        "Submitted",
        "Clinical question and minimum relevant context",
      ),
      step(
        "Accept service duty",
        "performer",
        "Accepted",
        "Acceptance and named analytical responsibility",
      ),
      step(
        "Record specimen receipt",
        "performer",
        "Specimen received",
        "Original specimen reference and identity checks",
      ),
      step(
        "Record analytical checks",
        "performer",
        "Quality checks recorded",
        "Quality-control evidence reference; no invented measurements",
      ),
      step(
        "Release report version",
        "performer",
        "Released",
        "Verified synthetic report and source reference",
      ),
      step(
        "Record clinical review",
        "care",
        "Reviewed",
        "Interpretation and required next action",
      ),
      step(
        "Resolve follow-up",
        "care",
        "Resolved",
        "Completion evidence for the recorded follow-up",
      ),
    ],
  },
  imaging: {
    name: "Imaging investigation",
    views: ["WF10", "WF17", "WF18", "WF36"],
    patient: true,
    create: "care",
    roles: { care: "Clinical practice", performer: "Diagnostic reporting" },
    steps: [
      step(
        "Submit request",
        "care",
        "Submitted",
        "Question and permitted context",
      ),
      step(
        "Accept service duty",
        "performer",
        "Accepted",
        "Protocol and prerequisites review",
      ),
      step(
        "Record acquisition",
        "performer",
        "Acquisition recorded",
        "Acquisition reference and checks",
      ),
      step(
        "Release report version",
        "performer",
        "Released",
        "Verified report reference and limitations",
      ),
      step(
        "Record clinical review",
        "care",
        "Reviewed",
        "Clinical review and next action",
      ),
      step(
        "Resolve follow-up",
        "care",
        "Resolved",
        "Evidence of follow-up completion",
      ),
    ],
  },
  medicine: {
    name: "Medicines lifecycle",
    views: ["WF12", "WF13", "WF14", "WF38"],
    patient: true,
    create: "care",
    roles: {
      care: "Clinical practice",
      pharmacy: "Medicines review",
      nursing: "Nursing care",
    },
    steps: [
      step(
        "Confirm order version",
        "care",
        "Confirmed order",
        "Synthetic medicine, formulation, dose, route, schedule, indication and safety-review evidence",
      ),
      step(
        "Record pharmacy review",
        "pharmacy",
        "Pharmacy reviewed",
        "Review outcome, reconciliation and interventions",
      ),
      step(
        "Record supply",
        "pharmacy",
        "Supplied",
        "Synthetic stock/lot reference and quantity supplied",
      ),
      step(
        "Record administration",
        "nursing",
        "Administration recorded",
        "Actual walkthrough outcome, time, identity and administration checks",
      ),
      step(
        "Record monitoring review",
        "care",
        "Resolved",
        "Monitoring and reconciliation outcome",
      ),
    ],
  },
  procedure: {
    name: "Procedure & recovery",
    views: ["WF19", "WF20", "CF04"],
    patient: true,
    create: "care",
    roles: {
      care: "Clinical practice",
      procedure: "Procedural care",
      operations: "Resource coordination",
      nursing: "Nursing care",
    },
    steps: [
      step(
        "Submit procedure plan",
        "care",
        "Requested",
        "Indication, procedure scope and required assessments",
      ),
      step(
        "Accept procedural responsibility",
        "procedure",
        "Accepted",
        "Named procedural and anaesthetic responsibilities",
      ),
      step(
        "Confirm readiness",
        "procedure",
        "Ready",
        "Consent, local safety checks, staffing, sterile equipment and recovery evidence",
      ),
      step(
        "Reserve procedure resources",
        "operations",
        "Scheduled",
        "Room, team, equipment, time and capacity confirmation",
      ),
      step(
        "Record procedure completion",
        "procedure",
        "Procedure recorded",
        "Synthetic procedure record reference, specimens and pending actions",
      ),
      step(
        "Accept recovery duty",
        "nursing",
        "Recovery accepted",
        "Received patient, recovery scope and pending monitoring",
      ),
      step(
        "Review continuing care",
        "care",
        "Resolved",
        "Recovery disposition and owned follow-up",
      ),
    ],
  },
  bed: {
    name: "Bed & capacity coordination",
    views: ["WF21"],
    patient: true,
    create: "care",
    roles: {
      care: "Clinical practice",
      operations: "Resource coordination",
      nursing: "Nursing care",
    },
    steps: [
      step(
        "Request capacity",
        "care",
        "Requested",
        "Required setting and constraints",
      ),
      step(
        "Reserve capacity",
        "operations",
        "Reserved",
        "Named bed or location and readiness",
      ),
      step(
        "Confirm physical arrival",
        "nursing",
        "Arrived",
        "Receipt time and location; care ownership is separate",
      ),
      step(
        "Release capacity",
        "operations",
        "Resolved",
        "Departure confirmation and turnaround responsibility",
      ),
    ],
  },
  allied: {
    name: "Professional referral",
    views: ["WF23", "WF36"],
    patient: true,
    create: "care",
    roles: { care: "Clinical practice", performer: "Allied professional care" },
    steps: [
      step(
        "Submit referral",
        "care",
        "Submitted",
        "Question, scope and relevant context",
      ),
      step(
        "Accept service duty",
        "performer",
        "Accepted",
        "Accepted professional scope",
      ),
      step(
        "Record professional plan",
        "performer",
        "Plan recorded",
        "Assessment, functional goals and proposed interventions",
      ),
      step(
        "Record service outcome",
        "performer",
        "Released",
        "Delivered work and continuing recommendations",
      ),
      step(
        "Review recommendations",
        "care",
        "Resolved",
        "Care decision and follow-up owner",
      ),
    ],
  },
  discharge: {
    name: "Discharge & continuing care",
    views: ["WF43"],
    patient: true,
    create: "care",
    roles: { care: "Clinical practice", nursing: "Nursing care" },
    steps: [
      step(
        "Prepare transition",
        "care",
        "Prepared",
        "Disposition, reconciled medicines and outstanding-work owners",
      ),
      step(
        "Confirm receiving arrangements",
        "nursing",
        "Arrangements confirmed",
        "Named follow-up contact, patient information and receipt evidence",
      ),
      step(
        "Confirm care transition",
        "care",
        "Resolved",
        "Reviewed discharge summary and explicit continuing responsibility",
      ),
    ],
  },
  external: {
    name: "Network / external referral",
    views: ["CF05", "WF10"],
    patient: true,
    create: "care",
    external: true,
    roles: { care: "Clinical practice" },
    steps: [
      step(
        "Submit external referral",
        "care",
        "Awaiting confirmation",
        "Agreed provider, permitted disclosure and exchange reference",
      ),
      step(
        "Record external acceptance",
        "care",
        "Accepted externally",
        "Authoritative external acceptance evidence and agreed service scope",
      ),
      step(
        "Record returned evidence",
        "care",
        "Released",
        "External report source, version and author",
      ),
      step(
        "Review external outcome",
        "care",
        "Resolved",
        "Clinical review and continuing owner",
      ),
    ],
  },
  resource: {
    name: "Resource & support request",
    views: ["WF24"],
    create: "operations",
    roles: { operations: "Resource coordination" },
    steps: [
      step(
        "Submit support request",
        "operations",
        "Submitted",
        "Resource, need, owner and local priority",
      ),
      step(
        "Record fulfilment plan",
        "operations",
        "Planned",
        "Capacity, maintenance or sterile-supply dependencies",
      ),
      step(
        "Record fulfilment evidence",
        "operations",
        "Resolved",
        "Completed support and recipient receipt",
      ),
    ],
  },
  finance: {
    name: "Finance & procurement",
    views: ["WF25"],
    create: "finance",
    roles: { finance: "Financial operations", reviewer: "Governance review" },
    steps: [
      step(
        "Submit financial item",
        "finance",
        "Submitted",
        "Synthetic cost item, supplier or coverage reference",
      ),
      step(
        "Record delegated review",
        "reviewer",
        "Approved",
        "Independent financial authority and decision evidence",
      ),
      step(
        "Record completion",
        "finance",
        "Resolved",
        "Synthetic ledger/procurement reference; no payment sent",
      ),
    ],
  },
  governance: {
    name: "Safety, quality & privacy review",
    views: ["WF26"],
    create: "caseOwner",
    roles: { caseOwner: "Governance review", reviewer: "Governance review" },
    steps: [
      step(
        "Open scoped review",
        "caseOwner",
        "Open",
        "Incident or review purpose without unnecessary patient details",
      ),
      step(
        "Record review outcome",
        "caseOwner",
        "Action required",
        "Findings, named remedial owner and due arrangement",
      ),
      step(
        "Verify corrective action",
        "reviewer",
        "Resolved",
        "Independent verification and closure rationale",
      ),
    ],
  },
  integration: {
    name: "Integration recovery",
    views: ["WF27", "WF35"],
    create: "technical",
    roles: { technical: "Technical operations" },
    steps: [
      step(
        "Register unresolved operation",
        "technical",
        "Uncertain",
        "Original operation key, destination and last confirmed evidence",
      ),
      step(
        "Reconcile authoritative outcome",
        "technical",
        "Reconciled",
        "Evidence: original operation applied once or confirmed not applied",
      ),
      step(
        "Confirm recovery closure",
        "technical",
        "Resolved",
        "Original result or safe retry outcome; no live request sent",
      ),
    ],
  },
  learning: {
    name: "Education & simulation session",
    views: ["WF28"],
    create: "science",
    roles: { science: "Scientific work", reviewer: "Scientific review" },
    steps: [
      step(
        "Submit session plan",
        "science",
        "Submitted",
        "Learning objective, synthetic scenario, facilitator and environment",
      ),
      step(
        "Approve session preparation",
        "reviewer",
        "Approved",
        "Purpose, permissions, participant safety and source checks",
      ),
      step(
        "Record session debrief",
        "science",
        "Resolved",
        "Walkthrough debrief and learning actions; no simulation engine run",
      ),
    ],
  },
  planning: {
    name: "Scientific planning preparation",
    views: ["WF29"],
    create: "science",
    roles: { science: "Scientific work", reviewer: "Scientific review" },
    steps: [
      step(
        "Submit planning manifest",
        "science",
        "Submitted",
        "Approved source reference, intended use, version and limitations",
      ),
      step(
        "Review intended use",
        "reviewer",
        "Approved",
        "Purpose-specific evidence and human-review boundaries",
      ),
      step(
        "Archive reviewed manifest",
        "science",
        "Resolved",
        "Prepared planning manifest only; no computation or MedMD output",
      ),
    ],
  },
  study: {
    name: "Study & protocol coordination",
    views: ["WF30", "WF32"],
    create: "science",
    roles: { science: "Scientific work", reviewer: "Scientific review" },
    steps: [
      step(
        "Submit study protocol",
        "science",
        "Submitted",
        "Protocol version, purpose, sponsor and proposed responsibilities",
      ),
      step(
        "Record governance decision",
        "reviewer",
        "Approved",
        "Ethics/consent references, permissions and permitted use",
      ),
      step(
        "Record study activity",
        "science",
        "Activity recorded",
        "Synthetic activity log, deviations and evidence references",
      ),
      step(
        "Review study closure",
        "reviewer",
        "Resolved",
        "Review of obligations, retention and closure evidence",
      ),
    ],
  },
  experiment: {
    name: "Research experiment manifest",
    views: ["WF31", "WF32"],
    create: "science",
    roles: { science: "Scientific work", reviewer: "Scientific review" },
    steps: [
      step(
        "Submit experiment manifest",
        "science",
        "Submitted",
        "Approved dataset reference, lineage, version, purpose and reproducibility plan",
      ),
      step(
        "Review data permission",
        "reviewer",
        "Approved",
        "Permitted purpose, restrictions and governance reference",
      ),
      step(
        "Record reproducibility review",
        "science",
        "Resolved",
        "Manifest review only; no model execution or patient-data export",
      ),
    ],
  },
  capability: {
    name: "Scientific capability governance",
    views: ["WF33"],
    create: "science",
    roles: { science: "Scientific work", reviewer: "Scientific review" },
    steps: [
      step(
        "Submit capability evidence",
        "science",
        "Submitted",
        "Capability version, intended use and validation references",
      ),
      step(
        "Record purpose-specific decision",
        "reviewer",
        "Approved",
        "Limits, monitoring owner and required review evidence",
      ),
      step(
        "Record monitoring review",
        "reviewer",
        "Resolved",
        "Monitoring findings and retained restrictions; no engine enabled",
      ),
    ],
  },
  supervision: {
    name: "Supervised contribution",
    views: ["WF34", "WF38"],
    patient: true,
    create: "trainee",
    roles: { trainee: "Supervised contribution", care: "Clinical practice" },
    steps: [
      step(
        "Submit supervised contribution",
        "trainee",
        "Awaiting supervisor",
        "Original author, scope and synthetic documentation",
      ),
      step(
        "Record supervisor review",
        "care",
        "Resolved",
        "Independent supervisor decision; contributor never self-signs",
      ),
    ],
  },
};
export const initialHospital = () => ({
  version: 1,
  items: [],
  operations: {},
  history: [],
  drafts: {},
});
export function hasPrivilege(inst, id, action) {
  const a = appointment(inst, id);
  const p =
    a?.privileges?.[action] ||
    (a?.privilege?.action === action ? a.privilege : null);
  return !!(
    p &&
    p.decision === "Approve with conditions" &&
    p.until >= reviewDate
  );
}
export function eligibleFor(inst, kind, role) {
  const fn = workflows[kind]?.roles[role];
  return inst.assignments.filter(
    (a) =>
      a.function === fn &&
      appointment(inst, a.id) &&
      hasPrivilege(inst, a.id, `Workflow: ${kind}`),
  );
}
export const itemOwner = (item) =>
  item.returned || ["Declined", "Resolved"].includes(item.status)
    ? item.sender
    : item.owners[workflows[item.kind].steps[item.position]?.role] ||
      item.sender;
export function hospitalVisible(state, inst, id) {
  if (!appointment(inst, id)) return [];
  return state.items.filter(
    (w) =>
      Object.values(w.owners).includes(id) &&
      (w.position > 0 || w.sender === id),
  );
}
export function hospitalChange(input, care, inst, e) {
  if (e.institutionId !== inst.id)
    throw Error("This work belongs to another institution.");
  if (!e.operationId) throw Error("An operation reference is required.");
  const fingerprint = JSON.stringify(e);
  if (input.operations[e.operationId]) {
    if (input.operations[e.operationId] !== fingerprint)
      throw Error("Operation reference already used for different work.");
    return input;
  }
  const s = structuredClone(input);
  let w = s.items.find((w) => w.id === e.itemId);
  const required = (v, label) => {
    if (!v?.trim()) throw Error(`${label} is required.`);
    return v.trim();
  };
  const authorize = (kind, role, id) => {
    if (!eligibleFor(inst, kind, role).some((a) => a.id === id))
      throw Error(
        "A current approved appointment and separate action-specific workflow approval are required.",
      );
  };
  if (e.type === "CREATE") {
    const d = workflows[e.kind];
    if (!d) throw Error("Unknown workflow.");
    authorize(e.kind, d.create, e.assignmentId);
    const episode = care.episodes.find((x) => x.id === e.episodeId);
    if (d.patient) {
      if (
        !episode ||
        !visibleEpisodes(care, inst, e.assignmentId).some(
          (x) => x.id === episode.id,
        )
      )
        throw Error(
          "An allocated patient or accepted service relationship is required.",
        );
      if (d.create === "care" && episode.owner !== e.assignmentId)
        throw Error("The accountable owner must initiate this work.");
      if (episode.status === "Discharged" && e.kind !== "external")
        throw Error(
          "This episode has transitioned; use its recorded follow-up responsibilities.",
        );
    }
    const owners = { ...e.owners, [d.create]: e.assignmentId };
    for (const role of Object.keys(d.roles))
      authorize(e.kind, role, owners[role]);
    if (
      owners.reviewer === e.assignmentId ||
      (d.create === "trainee" && owners.care === e.assignmentId)
    )
      throw Error("Independent review cannot be self-assigned.");
    const service = d.external
      ? inst.services.find(
          (x) =>
            x.id === e.serviceId &&
            x.status === "Active" &&
            ["External provider", "Network partner"].includes(x.delivery),
        )
      : null;
    if (d.external && !service)
      throw Error("Choose an active agreed network or external service.");
    w = {
      id: `WORK-${String(s.items.length + 1).padStart(3, "0")}`,
      kind: e.kind,
      episodeId: d.patient ? episode.id : null,
      patient: d.patient
        ? { name: episode.name, identity: episode.identity }
        : null,
      institutionId: inst.id,
      title: required(e.title, "Work title"),
      purpose: required(e.purpose, "Purpose and scope"),
      owners,
      sender: e.assignmentId,
      serviceId: service?.id || null,
      position: 0,
      status: "Draft",
      versions: [],
      history: [],
      uncertain: false,
      returned: false,
    };
    s.items.push(w);
  } else {
    if (!w) throw Error("Work item not found in this institution.");
    const d = workflows[w.kind],
      stage = w.status === "Resolved" ? null : d.steps[w.position];
    if (!hospitalVisible(s, inst, e.assignmentId).some((x) => x.id === w.id))
      throw Error("This appointment has no responsibility for this work.");
    if (e.type === "DRAFT") {
      s.drafts ||= {};
      s.drafts[`${w.id}:${e.assignmentId}`] = e.evidence || "";
      return s;
    } else if (e.type === "ADVANCE") {
      if (!stage || w.status === "Declined")
        throw Error("This work has no open next step.");
      if (w.uncertain)
        throw Error("Reconcile the original operation before advancing.");
      if (w.owners[stage.role] !== e.assignmentId)
        throw Error("The named owner of this step must act.");
      authorize(w.kind, stage.role, e.assignmentId);
      if (w.returned)
        throw Error("The original sender must revise the returned work.");
      if (!e.confirmed)
        throw Error("Review and explicitly confirm this synthetic version.");
      const evidence = required(e.evidence, stage.evidence);
      w.versions.push({
        number: w.versions.length + 1,
        action: stage.action,
        author: e.assignmentId,
        evidence,
        status: stage.status,
      });
      w.status = stage.status;
      w.position++;
    } else if (e.type === "RETURN" || e.type === "DECLINE") {
      if (
        !stage ||
        w.position === 0 ||
        e.assignmentId !== itemOwner(w) ||
        e.assignmentId === w.sender
      )
        throw Error(
          "Only the named receiving owner can return or decline pending work.",
        );
      authorize(w.kind, stage.role, e.assignmentId);
      required(e.evidence, "Decision reason");
      w.returned = e.type === "RETURN";
      w.status = e.type === "RETURN" ? "Returned for revision" : "Declined";
    } else if (e.type === "REVISE") {
      if (!w.returned || e.assignmentId !== w.sender)
        throw Error("Only the original sender can revise returned work.");
      authorize(w.kind, d.create, e.assignmentId);
      w.purpose = required(e.evidence, "Revised scope and response");
      w.returned = false;
      // A changed medication request is a new unsigned version; the earlier
      // confirmation must not authorise a changed order.
      if (w.kind === "medicine") {
        w.position = 0;
        w.status = "Revised draft";
      } else w.status = "Resubmitted";
    } else if (e.type === "RESOLVE_DECLINE") {
      if (w.status !== "Declined" || e.assignmentId !== w.sender)
        throw Error("The sending owner must resolve this refused request.");
      authorize(w.kind, d.create, e.assignmentId);
      w.closure = required(
        e.evidence,
        "Alternative arrangement and retained responsibilities",
      );
      w.status = "Resolved";
    } else if (e.type === "AMEND") {
      if (
        !["laboratory", "imaging"].includes(w.kind) ||
        !["Released", "Reviewed", "Resolved"].includes(w.status) ||
        !w.versions.some((v) => v.status === "Released") ||
        w.owners.performer !== e.assignmentId
      )
        throw Error(
          "Only the reporting owner can amend a released diagnostic report.",
        );
      authorize(w.kind, "performer", e.assignmentId);
      if (!e.confirmed)
        throw Error("Explicit review of the corrected version is required.");
      required(e.evidence, "Correction and reason");
      w.versions.push({
        number: w.versions.length + 1,
        action: "Amended report",
        author: e.assignmentId,
        evidence: e.evidence,
        status: "Released",
      });
      w.position = d.steps.findIndex((x) => x.status === "Reviewed");
      w.status = "Released";
    } else if (e.type === "UNCERTAIN") {
      if (!stage || e.assignmentId !== itemOwner(w))
        throw Error(
          "Only the current step owner can record an unresolved outcome.",
        );
      authorize(w.kind, stage.role, e.assignmentId);
      required(e.evidence, "Original operation reference and known outcome");
      w.uncertain = true;
    } else if (e.type === "RECONCILE") {
      if (!w.uncertain || e.assignmentId !== itemOwner(w))
        throw Error("The original step owner must reconcile this operation.");
      authorize(w.kind, stage.role, e.assignmentId);
      required(e.evidence, "Authoritative reconciliation evidence");
      w.uncertain = false;
    } else throw Error("Unknown workflow action.");
  }
  const event = {
    sequence: s.history.length + 1,
    itemId: w.id,
    type: e.type,
    actor: e.assignmentId,
    evidence: e.evidence || w.purpose,
    operationId: e.operationId,
  };
  delete s.drafts?.[`${w.id}:${e.assignmentId}`];
  w.history.push(event);
  s.history.push(event);
  s.operations[e.operationId] = fingerprint;
  return s;
}

export function transferHospitalCare(
  input,
  inst,
  episodeId,
  oldOwner,
  newOwner,
) {
  const s = structuredClone(input);
  for (const w of s.items.filter(
    (w) => w.episodeId === episodeId && w.owners.care === oldOwner,
  )) {
    if (
      w.position < workflows[w.kind].steps.length &&
      w.status !== "Declined" &&
      !eligibleFor(inst, w.kind, "care").some((a) => a.id === newOwner)
    )
      throw Error(
        `Receiving appointment lacks separate ${workflows[w.kind].name} approval for pending work.`,
      );
    w.owners.care = newOwner;
    if (w.sender === oldOwner) {
      w.requester ||= oldOwner;
      w.sender = newOwner;
    }
    const e = {
      sequence: s.history.length + 1,
      itemId: w.id,
      type: "Accepted care handover",
      actor: newOwner,
      evidence:
        "Responsibility moved with accepted episode handover; original requester retained.",
    };
    w.history.push(e);
    s.history.push(e);
  }
  return s;
}

// Apply the disposition as part of the same local state update as its final review.
// Pending work remains with named owners after the episode changes care setting.
export function applyHospitalCareEffects(previous, next, originalCare, inst) {
  const care = structuredClone(originalCare);
  for (const item of next.items) {
    const old = previous.items.find((w) => w.id === item.id);
    if (
      item.kind !== "discharge" ||
      item.status !== "Resolved" ||
      old?.status === "Resolved"
    )
      continue;
    const episode = care.episodes.find((e) => e.id === item.episodeId);
    if (!episode || episode.owner !== item.owners.care)
      throw Error(
        "Current accountable care owner must confirm the transition.",
      );
    if (
      episode.notes.some((n) => n.status === "Unsigned") ||
      Object.values(care.drafts || {}).some(
        (d) => d.episodeId === episode.id && d.content.trim(),
      )
    )
      throw Error(
        "Unsigned care documentation remains; complete its authorised review before transition.",
      );
    const pending = next.items.filter(
      (w) =>
        w.episodeId === episode.id &&
        w.id !== item.id &&
        w.status !== "Resolved",
    );
    if (pending.some((w) => !appointment(inst, itemOwner(w))))
      throw Error("Pending follow-up has no current approved owner.");
    if (episode.transfers.some((o) => o.status === "Offered"))
      throw Error(
        "An unresolved transfer remains. Complete or decline that handover before discharge.",
      );
    episode.status = "Discharged";
    episode.discharge = {
      workId: item.id,
      owner: episode.owner,
      pending: pending.map((w) => ({ id: w.id, owner: itemOwner(w) })),
    };
    episode.history.push({
      type: "DISCHARGE",
      actor: episode.owner,
      reason: "Confirmed transition; pending work retains its named owners.",
      sequence: episode.history.length + 1,
    });
    care.history.push({
      type: "DISCHARGE",
      institution: inst.id,
      episode: episode.id,
      actor: episode.owner,
      sequence: care.history.length + 1,
    });
  }
  return care;
}
