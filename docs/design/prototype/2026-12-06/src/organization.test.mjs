import { test } from "node:test";
import assert from "node:assert/strict";
import {
  initialOrganization,
  currentInstitution as current,
  organizationChange as change,
  activeAppointments,
  requiredReadiness,
} from "./organization.mjs";
const proposed = (o, patch = {}) => {
  const s = current(o).services.find((s) => s.name === "Laboratory services");
  return change(o, {
    type: "SERVICE_DRAFT",
    actor: "administrator",
    id: s.id,
    values: {
      ...s,
      departmentId: s.departmentId || "",
      reason: "Synthetic change reason",
      ...patch,
    },
  });
};
const appointment = (o, patch = {}) =>
  change(o, {
    type: "ASSIGNMENT_DRAFT",
    actor: "workforce",
    values: {
      staffId: "new",
      serviceId: current(o).services[0].id,
      function: "Service coordination",
      scope: "Scoped duty coverage",
      reason: "Synthetic staffing need",
      start: "2026-12-06",
      end: "2026-12-31",
      supervisor: "",
      ...patch,
    },
  });
const reviewLast = (o) =>
  change(o, {
    type: "ASSIGNMENT_REVIEW",
    actor: "assignment-reviewer",
    id: current(o).assignments.at(-1).id,
    approve: true,
    reason: "Synthetic workforce review",
  });
test("service draft retains live owner and version", () => {
  const before = initialOrganization();
  const after = proposed(before, { owner: "Proposed owner" });
  const s = current(after).services.find(
    (s) => s.name === "Laboratory services",
  );
  assert.equal(s.status, "Active");
  assert.equal(s.owner, "Laboratory services lead");
  assert.equal(s.version, 1);
  assert.equal(s.draft.owner, "Proposed owner");
  assert.equal(
    current(before).services.find((x) => x.id === s.id)?.draft,
    null,
  );
});
test("activation needs separate reviewer and all prerequisites, then retains previous version", () => {
  const o = proposed(initialOrganization(), { owner: "New owner" });
  const s = current(o).services.find((s) => s.draft);
  const e = {
    type: "SERVICE_REVIEW",
    actor: "service-reviewer",
    id: s.id,
    approve: true,
    reason: "Reviewed configuration",
    checks: {},
  };
  assert.throws(() => change(o, e));
  assert.throws(() =>
    change(o, {
      ...e,
      actor: "administrator",
      checks: { workforce: true, resources: true, continuity: true },
    }),
  );
  const n = change(o, {
    ...e,
    checks: { workforce: true, resources: true, continuity: true },
  });
  const next = current(n).services.find((x) => x.id === s.id);
  assert.equal(next.owner, "New owner");
  assert.equal(next.history[0].configuration.owner, s.owner);
  assert.equal(next.version, 2);
});
test("pending duties block suspension and delivery changes", () => {
  let o = initialOrganization();
  const s = current(o).services.find((s) => s.name === "General Medicine");
  assert.throws(() =>
    change(o, {
      type: "SERVICE_SUSPEND",
      actor: "administrator",
      id: s.id,
      reason: "Synthetic outage",
    }),
  );
  o = change(o, {
    type: "SERVICE_DRAFT",
    actor: "administrator",
    id: s.id,
    values: {
      ...s,
      delivery: "External provider",
      provider: "Approved partner",
      reason: "Proposed external delivery",
    },
  });
  assert.throws(() =>
    change(o, {
      type: "SERVICE_REVIEW",
      actor: "service-reviewer",
      id: s.id,
      approve: true,
      reason: "Review",
      checks: { agreement: true, continuity: true },
    }),
  );
});
test("external service requires named provider and different readiness from local service", () => {
  assert.throws(() =>
    proposed(initialOrganization(), {
      delivery: "External provider",
      provider: "",
    }),
  );
  assert.deepEqual(requiredReadiness({ delivery: "External provider" }), [
    "agreement",
    "continuity",
  ]);
  assert.deepEqual(requiredReadiness({ delivery: "Not offered" }), [
    "continuity",
  ]);
});
test("compact practice has real combined services and no fabricated department requirement", () => {
  const o = initialOrganization();
  o.selected = "compact";
  assert.equal(current(o).departments.length, 0);
  assert.equal(current(o).services[0].departmentId, null);
  assert.equal(activeAppointments(current(o), "alex").length, 1);
});
test("diagnostic institution does not depend on wards or clinical consultation", () => {
  const o = initialOrganization();
  o.selected = "diagnostic";
  assert.equal(activeAppointments(current(o), "alex").length, 0);
  assert.equal(activeAppointments(current(o), "sam").length, 1);
  assert.ok(
    current(o).services.every(
      (s) => !/ward|clinical consultation/i.test(s.name),
    ),
  );
});
test("a draft appointment grants no workspace; workforce approval grants context without privileges", () => {
  let o = appointment(initialOrganization());
  assert.equal(activeAppointments(current(o), "new").length, 0);
  o = reviewLast(o);
  assert.equal(activeAppointments(current(o), "new").length, 1);
  assert.equal(activeAppointments(current(o), "new")[0].privilege, null);
});
test("multiple approved appointments expose only that person's actual scopes", () => {
  let o = appointment(initialOrganization(), { staffId: "alex" });
  o = reviewLast(o);
  const scopes = activeAppointments(current(o), "alex");
  assert.equal(scopes.length, 2);
  assert.ok(scopes.every((a) => a.staffId === "alex"));
  assert.equal(activeAppointments(current(o), "new").length, 0);
});
test("future, expired, ended and unavailable appointments do not open workspaces", () => {
  let o = appointment(initialOrganization(), {
    start: "2027-01-01",
    end: "2027-02-01",
  });
  o = reviewLast(o);
  assert.equal(activeAppointments(current(o), "new").length, 0);
  assert.equal(activeAppointments(current(o), "new", "2027-03-01").length, 0);
  const a = current(o).assignments.at(-1);
  o = change(o, {
    type: "ASSIGNMENT_END",
    actor: "workforce",
    id: a.id,
    reason: "Cover ended",
  });
  assert.equal(activeAppointments(current(o), "new", "2027-01-15").length, 0);
  assert.equal(current(o).assignments.at(-1).history.at(-1).outcome, "Ended");
});
test("invalid dates, duplicate overlapping appointments and missing supervisors are rejected", () => {
  assert.throws(() =>
    appointment(initialOrganization(), { start: "2026-02-31" }),
  );
  assert.throws(() =>
    appointment(initialOrganization(), { function: "Supervised contribution" }),
  );
  const o = appointment(initialOrganization());
  assert.throws(() => appointment(o));
});
test("professional decision is separate and remains action-specific", () => {
  let o = reviewLast(appointment(initialOrganization()));
  const a = current(o).assignments.at(-1);
  const e = {
    type: "PRIVILEGE_REVIEW",
    actor: "professional-reviewer",
    id: a.id,
    action: "Supervised assessment contribution",
    evidence: "SYN-EVIDENCE-001",
    decision: "Approve with conditions",
    conditions: "Named supervisor review required",
    until: "2026-12-31",
    reason: "Synthetic decision",
  };
  assert.throws(() => change(o, { ...e, actor: "workforce" }));
  assert.throws(() => change(o, { ...e, evidence: "" }));
  o = change(o, e);
  assert.equal(current(o).assignments.at(-1).privilege.action, e.action);
  assert.equal(
    current(o).assignments.at(-1).privilege.conditions,
    e.conditions,
  );
});
test("ending an appointment cannot discard unresolved owned work", () => {
  const o = initialOrganization();
  const a = current(o).assignments.find((a) => a.staffId === "alex");
  assert.throws(() =>
    change(o, {
      type: "ASSIGNMENT_END",
      actor: "workforce",
      id: a.id,
      reason: "End shift",
    }),
  );
  assert.equal(activeAppointments(current(o), "alex").length, 1);
});
test("institution-scoped identifiers cannot mutate another institution", () => {
  const o = initialOrganization();
  const external = o.institutions.diagnostic.services[0];
  assert.throws(() =>
    change(o, {
      type: "SERVICE_SUSPEND",
      actor: "administrator",
      id: external.id,
      reason: "Cross institution attempt",
    }),
  );
  assert.equal(o.institutions.diagnostic.services[0].status, "Active");
});
test("workforce cannot be assigned to an external-provider arrangement", () => {
  const o = initialOrganization();
  const external = current(o).services.find(
    (s) => s.delivery === "External provider",
  );
  assert.throws(() => appointment(o, { serviceId: external.id }));
});
test("department creation never activates services or grants appointments", () => {
  const o = initialOrganization();
  o.selected = "compact";
  const a = current(o).assignments.length;
  const count = current(o).services.length;
  const n = change(o, {
    type: "DEPARTMENT_CREATE",
    actor: "administrator",
    name: "Locally configured unit",
    owner: "Synthetic lead",
  });
  assert.equal(current(n).departments.length, 1);
  assert.equal(current(n).services.length, count);
  assert.equal(current(n).assignments.length, a);
});
test("returned appointment can be revised without losing the decision or granting early access", () => {
  let o = appointment(initialOrganization());
  const a = current(o).assignments.at(-1);
  o = change(o, {
    type: "ASSIGNMENT_REVIEW",
    actor: "assignment-reviewer",
    id: a.id,
    approve: false,
    reason: "Clarify duty scope",
  });
  assert.equal(activeAppointments(current(o), "new").length, 0);
  o = change(o, {
    type: "ASSIGNMENT_DRAFT",
    actor: "workforce",
    id: a.id,
    values: {
      ...current(o).assignments.at(-1),
      scope: "Revised scoped duty",
      reason: "Corrected scope",
    },
  });
  assert.equal(current(o).assignments.at(-1).status, "Draft");
  assert.equal(
    current(o).assignments.at(-1).history[0].reason,
    "Clarify duty scope",
  );
  assert.equal(activeAppointments(current(o), "new").length, 0);
  o = reviewLast(o);
  assert.equal(activeAppointments(current(o), "new").length, 1);
});
test("new service remains unactivated and existing approved appointments cannot be overwritten", () => {
  const o = initialOrganization();
  const n = change(o, {
    type: "SERVICE_DRAFT",
    actor: "administrator",
    values: {
      name: "New scoped service",
      departmentId: "",
      delivery: "On site",
      owner: "Synthetic lead",
      reason: "New service proposal",
    },
  });
  assert.equal(current(n).services.at(-1).status, "Draft");
  assert.equal(current(n).services.at(-1).version, 0);
  const a = current(o).assignments[0];
  assert.throws(() =>
    change(o, {
      type: "ASSIGNMENT_DRAFT",
      actor: "workforce",
      id: a.id,
      values: { ...a, scope: "Overwrite attempt" },
    }),
  );
});
