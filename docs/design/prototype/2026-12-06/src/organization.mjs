// Synthetic design-review model. This is not workforce authentication or eligibility.
import { walkthroughPeople } from "./people.mjs";
export const reviewDate = "2026-12-06";
const validDate = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value || "") &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
export const functions = [
  "Clinical practice",
  "Nursing care",
  "Analytical work",
  "Diagnostic reporting",
  "Medicines review",
  "Service coordination",
  "Administrative operations",
  "Supervised contribution",
  "Procedural care",
  "Allied professional care",
  "Resource coordination",
  "Financial operations",
  "Governance review",
  "Technical operations",
  "Scientific work",
  "Scientific review",
];
export const staff = [
  { id: "alex", name: "Dr Alex Morgan", profession: "Clinical practitioner" },
  { id: "casey", name: "Casey Mensah", profession: "Nursing professional" },
  { id: "sam", name: "Sam Taylor", profession: "Laboratory scientist" },
  { id: "robin", name: "Robin Chen", profession: "Pharmacy professional" },
  { id: "new", name: "Taylor Avery", profession: "New workforce member" },
  ...walkthroughPeople.map(([id, name, profession]) => ({
    id,
    name,
    profession,
  })),
];
const reference = [
  ["acute", "Emergency & acute care", "Emergency care", "On site"],
  ["medicine", "Medical specialties", "General Medicine", "On site"],
  ["surgery", "Surgical specialties", "Surgical services", "On site"],
  [
    "perioperative",
    "Perioperative services",
    "Anaesthesia & theatre services",
    "On site",
  ],
  [
    "family",
    "Maternal & child health",
    "Maternal, neonatal & child services",
    "On site",
  ],
  ["cancer", "Cancer services", "Oncology & precision medicine", "On site"],
  [
    "neuro",
    "Neurological & mental-health services",
    "Neurology & mental-health care",
    "On site",
  ],
  ["lab", "Laboratory & transfusion", "Laboratory services", "On site"],
  [
    "imaging",
    "Imaging & physiological diagnostics",
    "Imaging services",
    "On site",
  ],
  ["pharmacy", "Pharmacy & medicines", "Pharmacy services", "On site"],
  ["allied", "Nursing & allied health", "Rehabilitation", "External provider"],
  [
    "operations",
    "Hospital operations",
    "Resources & operational support",
    "On site",
  ],
  ["governance", "Governance", "Safety, quality & privacy", "On site"],
  [
    "education",
    "Education & science",
    "Education, simulation & research",
    "On site",
  ],
  ["cancer", "Cancer services", "Radiotherapy", "Network partner"],
];
export const configurations = [
  {
    id: "reference",
    name: "Reference Hospital",
    description: "Comprehensive hospital",
    rows: reference,
  },
  {
    id: "compact",
    name: "Community Practice",
    description: "Combined services · No mandatory departments",
    rows: [
      [null, null, "Combined clinical service", "On site"],
      [null, null, "Diagnostic referral service", "External provider"],
    ],
  },
  {
    id: "specialist",
    name: "Specialist Hospital",
    description: "Specialist care with shared procedure resources",
    rows: [
      reference[2],
      reference[3],
      reference[10],
      [null, null, "Diagnostic referral service", "Network partner"],
    ],
  },
  {
    id: "diagnostic",
    name: "Diagnostic Centre",
    description: "Service intake, fulfilment and reporting",
    rows: [reference[7], reference[8]],
  },
  {
    id: "network",
    name: "Referring Facility",
    description: "Locally configured care and agreed external services",
    rows: [
      [null, null, "Combined clinical service", "On site"],
      [null, null, "Network diagnostics", "Network partner"],
    ],
  },
];
function seed(c) {
  const services = c.rows.map(
    ([departmentId, department, name, delivery], i) => ({
      id: `${c.id}-svc-${i + 1}`,
      departmentId,
      department,
      name,
      delivery,
      owner: `${name} lead`,
      provider:
        delivery === "On site"
          ? ""
          : delivery === "Network partner"
            ? "Agreed network service"
            : "Approved external provider",
      status: "Active",
      version: 1,
      openWork: c.id === "reference" && name === "General Medicine" ? 2 : 0,
      draft: null,
      history: [],
    }),
  );
  const assignments = [];
  const add = (person, service, fn) => {
    if (service)
      assignments.push({
        id: `${c.id}-appt-${assignments.length + 1}`,
        staffId: person,
        serviceId: service.id,
        function: fn,
        start: "2026-01-01",
        end: "2026-12-31",
        status: "Approved",
        scope: "Scoped service duties; case relationships evaluated separately",
        supervisor: "",
        reason: "Synthetic existing appointment",
        author: "Workforce fixture",
        approvedBy: "Avery Quinn",
        privilege: null,
        openWork: person === "alex" && c.id === "reference" ? 2 : 0,
        history: [],
      });
  };
  const clinical = services.find((s) =>
    [
      "General Medicine",
      "Combined clinical service",
      "Surgical services",
    ].includes(s.name),
  );
  add("alex", clinical, "Clinical practice");
  add("casey", clinical, "Nursing care");
  add(
    "sam",
    services.find((s) => s.name === "Laboratory services"),
    "Analytical work",
  );
  return {
    id: c.id,
    name: c.name,
    description: c.description,
    departments: [
      ...new Map(
        c.rows.filter((r) => r[0]).map((r) => [r[0], { id: r[0], name: r[1] }]),
      ).values(),
    ],
    services,
    assignments,
    history: [],
  };
}
export function initialOrganization() {
  return {
    version: 1,
    selected: "reference",
    institutions: Object.fromEntries(
      configurations.map((c) => [c.id, seed(c)]),
    ),
  };
}
export function currentInstitution(org) {
  return org.institutions[org.selected];
}
export function activeAppointments(institution, staffId, date = reviewDate) {
  return institution.assignments.filter(
    (a) =>
      a.staffId === staffId &&
      a.status === "Approved" &&
      a.start <= date &&
      a.end >= date &&
      institution.services.some(
        (s) =>
          s.id === a.serviceId &&
          s.status === "Active" &&
          s.delivery === "On site",
      ),
  );
}
export function requiredReadiness(draft) {
  return draft.delivery === "On site"
    ? ["workforce", "resources", "continuity"]
    : ["Network partner", "External provider"].includes(draft.delivery)
      ? ["agreement", "continuity"]
      : ["continuity"];
}
export function organizationChange(input, event) {
  const org = structuredClone(input);
  const inst = currentInstitution(org);
  const e = event;
  const role = e.actor;
  const requireRole = (allowed) => {
    if (!allowed.includes(role))
      throw Error("This decision belongs to a separate authorised reviewer.");
  };
  const service = () => {
    const s = inst.services.find((s) => s.id === e.id);
    if (!s) throw Error("Service is outside this institution.");
    return s;
  };
  const assignment = () => {
    const a = inst.assignments.find((a) => a.id === e.id);
    if (!a) throw Error("Appointment is outside this institution.");
    return a;
  };
  if (e.type === "DEPARTMENT_CREATE") {
    requireRole(["administrator"]);
    if (!e.name?.trim() || !e.owner?.trim())
      throw Error("Department name and accountable owner are required.");
    if (
      inst.departments.some(
        (d) => d.name.toLowerCase() === e.name.trim().toLowerCase(),
      )
    )
      throw Error("That department already exists.");
    inst.departments.push({
      id: `${inst.id}-dept-${inst.departments.length + 1}`,
      name: e.name.trim(),
      owner: e.owner.trim(),
    });
  }
  if (e.type === "SERVICE_DRAFT") {
    requireRole(["administrator"]);
    const d = { ...e.values };
    for (const key of ["name", "owner", "reason", "provider"])
      if (typeof d[key] === "string") d[key] = d[key].trim();
    if (!d.name?.trim() || !d.owner?.trim() || !d.reason?.trim())
      throw Error(
        "Service name, accountable owner and change reason are required.",
      );
    if (
      d.departmentId &&
      !inst.departments.some((x) => x.id === d.departmentId)
    )
      throw Error(
        "Choose an existing local department or the combined-service arrangement.",
      );
    if (
      ![
        "On site",
        "Network partner",
        "External provider",
        "Unavailable",
        "Not offered",
      ].includes(d.delivery)
    )
      throw Error("Choose a valid delivery arrangement.");
    if (
      ["Network partner", "External provider"].includes(d.delivery) &&
      !d.provider?.trim()
    )
      throw Error("Name the receiving provider or network service.");
    const duplicate = inst.services.some(
      (s) =>
        s.id !== e.id && s.name.toLowerCase() === d.name.trim().toLowerCase(),
    );
    if (duplicate) throw Error("A service with that name already exists.");
    let s = e.id ? service() : null;
    if (!s) {
      s = {
        id: `${inst.id}-svc-${inst.services.length + 1}`,
        name: d.name,
        departmentId: d.departmentId,
        department:
          inst.departments.find((x) => x.id === d.departmentId)?.name || null,
        delivery: d.delivery,
        owner: d.owner,
        status: "Draft",
        version: 0,
        openWork: 0,
        history: [],
      };
      inst.services.push(s);
    }
    s.draft = { ...d, author: "Jordan Lee", proposedVersion: s.version + 1 };
  }
  if (e.type === "SERVICE_REVIEW") {
    requireRole(["service-reviewer"]);
    const s = service();
    if (!s.draft) throw Error("There is no proposed configuration to review.");
    if (!e.reason?.trim()) throw Error("Record the review reason.");
    if (!e.approve) {
      s.history.push({
        outcome: "Returned for revision",
        reason: e.reason,
        reviewer: "Morgan Reed",
      });
    } else {
      const d = s.draft;
      if (!requiredReadiness(d).every((k) => e.checks?.[k]))
        throw Error(
          "Confirm the applicable readiness and continuity prerequisites.",
        );
      if (s.openWork > 0 && d.delivery !== s.delivery)
        throw Error(
          `${s.openWork} unresolved duties require an accepted continuity arrangement before changing delivery.`,
        );
      s.history.push({
        version: s.version,
        configuration: {
          name: s.name,
          delivery: s.delivery,
          owner: s.owner,
          provider: s.provider,
        },
        reason: d.reason,
        reviewer: "Morgan Reed",
        decisionReason: e.reason,
      });
      Object.assign(s, {
        name: d.name,
        departmentId: d.departmentId,
        department:
          inst.departments.find((x) => x.id === d.departmentId)?.name || null,
        delivery: d.delivery,
        provider: d.provider,
        owner: d.owner,
        version: d.proposedVersion,
        status: ["Not offered", "Unavailable"].includes(d.delivery)
          ? d.delivery
          : "Active",
        draft: null,
      });
    }
  }
  if (e.type === "SERVICE_SUSPEND") {
    requireRole(["administrator"]);
    const s = service();
    if (!e.reason?.trim())
      throw Error("Record the reason for changing availability.");
    if (s.openWork)
      throw Error(
        `${s.openWork} unresolved duties need accepted handover before suspension.`,
      );
    s.history.push({
      outcome: "Suspended",
      reason: e.reason,
      version: s.version,
    });
    s.status = "Unavailable";
  }
  if (e.type === "ASSIGNMENT_DRAFT") {
    requireRole(["workforce"]);
    const v = e.values;
    const existing = e.id ? assignment() : null;
    if (existing && !["Draft", "Returned"].includes(existing.status))
      throw Error(
        "An approved or ended appointment cannot be overwritten by a proposal.",
      );
    const s = inst.services.find((s) => s.id === v.serviceId);
    if (
      !staff.some((p) => p.id === v.staffId) ||
      !s ||
      s.status !== "Active" ||
      s.delivery !== "On site"
    )
      throw Error(
        "Choose a workforce member and an active on-site working service.",
      );
    if (
      !functions.includes(v.function) ||
      !v.scope?.trim() ||
      !v.reason?.trim()
    )
      throw Error("Function, duty scope and assignment reason are required.");
    if (!validDate(v.start) || !validDate(v.end) || v.end < v.start)
      throw Error("Enter a valid start and end date in order.");
    if (v.function === "Supervised contribution" && !v.supervisor?.trim())
      throw Error("A supervised appointment requires a named supervisor.");
    if (
      inst.assignments.some(
        (a) =>
          a.id !== e.id &&
          a.status !== "Ended" &&
          a.staffId === v.staffId &&
          a.serviceId === v.serviceId &&
          a.function === v.function &&
          a.start <= v.end &&
          a.end >= v.start,
      )
    )
      throw Error(
        "An overlapping appointment already exists for this person, service and function.",
      );
    const updated = {
      ...v,
      id: existing?.id || `${inst.id}-appt-${inst.assignments.length + 1}`,
      status: "Draft",
      author: "Jordan Lee",
      approvedBy: null,
      privilege: null,
      openWork: 0,
      history: existing
        ? [
            ...existing.history,
            {
              outcome: "Proposal revised",
              reason: existing.reason,
              scope: existing.scope,
              previousFunction: existing.function,
              previousValidity: `${existing.start} to ${existing.end}`,
            },
          ]
        : [],
    };
    if (existing) Object.assign(existing, updated);
    else inst.assignments.push(updated);
  }
  if (e.type === "ASSIGNMENT_REVIEW") {
    requireRole(["assignment-reviewer"]);
    const a = assignment();
    if (a.status !== "Draft")
      throw Error("Only a draft appointment can be reviewed.");
    const workingService = inst.services.find((s) => s.id === a.serviceId);
    if (
      e.approve &&
      (workingService?.status !== "Active" ||
        workingService?.delivery !== "On site")
    )
      throw Error(
        "The working service must still be active and on site before approval.",
      );
    if (!e.reason?.trim()) throw Error("Record the assignment review reason.");
    a.status = e.approve ? "Approved" : "Returned";
    a.approvedBy = "Avery Quinn";
    a.history.push({
      outcome: a.status,
      reason: e.reason,
      reviewer: "Avery Quinn",
    });
  }
  if (e.type === "PRIVILEGE_REVIEW") {
    requireRole(["professional-reviewer"]);
    const a = assignment();
    if (a.status !== "Approved")
      throw Error(
        "Review the workforce appointment separately before this privilege request.",
      );
    if (
      !e.action?.trim() ||
      !e.evidence?.trim() ||
      !e.reason?.trim() ||
      !validDate(e.until) ||
      e.until < reviewDate ||
      e.until < a.start ||
      e.until > a.end
    )
      throw Error(
        "Action scope, evidence, validity and decision reason are required.",
      );
    if (
      !["Request evidence", "Approve with conditions", "Decline"].includes(
        e.decision,
      )
    )
      throw Error("Choose a professional decision.");
    if (e.decision === "Approve with conditions" && !e.conditions?.trim())
      throw Error("Record the approval conditions.");
    a.privilege = {
      action: e.action,
      evidence: e.evidence,
      until: e.until,
      decision: e.decision,
      conditions: e.conditions || "",
      reason: e.reason,
      reviewer: "Dr Riley Park",
    };
    a.privileges = { ...a.privileges, [e.action]: a.privilege };
    a.history.push({
      outcome: "Professional decision recorded",
      ...a.privilege,
    });
  }
  if (e.type === "ASSIGNMENT_END") {
    requireRole(["workforce"]);
    const a = assignment();
    if (!e.reason?.trim())
      throw Error("Record the reason for ending this appointment.");
    if (a.openWork)
      throw Error(
        `${a.openWork} unresolved duties retain their owner until accepted handover.`,
      );
    a.status = "Ended";
    a.history.push({ outcome: "Ended", reason: e.reason, retained: true });
  }
  inst.history.push({
    sequence: inst.history.length + 1,
    type: e.type,
    actor: role,
    id: e.id || null,
  });
  return org;
}
