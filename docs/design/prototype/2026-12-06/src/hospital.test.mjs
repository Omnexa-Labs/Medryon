import test from "node:test";
import assert from "node:assert/strict";
import { initialOrganization } from "./organization.mjs";
import { initialCare } from "./care.mjs";
import { prepareWalkthrough } from "./walkthrough.mjs";
import {
  workflows,
  initialHospital,
  hospitalChange,
  hospitalVisible,
  eligibleFor,
  transferHospitalCare,
  applyHospitalCareEffects,
} from "./hospital.mjs";
function setup(config = "reference") {
  const org = initialOrganization();
  org.selected = config;
  const demo = prepareWalkthrough(org, initialCare(), initialHospital());
  const inst = demo.organization.institutions[config];
  let state = demo.hospital;
  let seq = 0;
  const send = (e) => {
    state = hospitalChange(state, demo.care, inst, {
      ...e,
      institutionId: inst.id,
      operationId: `test-${++seq}`,
    });
    return state;
  };
  const create = (kind) => {
    const d = workflows[kind],
      owners = Object.fromEntries(
        Object.keys(d.roles).map((r) => [
          r,
          eligibleFor(inst, kind, r).find(
            (a) =>
              r !== "reviewer" ||
              a.id !== eligibleFor(inst, kind, d.create)[0].id,
          ).id,
        ]),
      );
    send({
      type: "CREATE",
      kind,
      assignmentId: owners[d.create],
      owners,
      title: `Synthetic ${kind}`,
      purpose: "Scoped synthetic purpose",
      episodeId: demo.episodeId,
      serviceId: inst.services.find((s) => s.delivery !== "On site")?.id,
    });
    return state.items.at(-1);
  };
  const advance = (w, extras = {}) => {
    const fresh = state.items.find((x) => x.id === w.id),
      d = workflows[fresh.kind],
      step = d.steps[fresh.position];
    return send({
      type: "ADVANCE",
      itemId: w.id,
      assignmentId: fresh.owners[step.role],
      evidence: "Synthetic review evidence",
      confirmed: true,
      ...extras,
    });
  };
  return {
    inst,
    care: demo.care,
    send,
    create,
    advance,
    get state() {
      return state;
    },
  };
}
for (const [kind, d] of Object.entries(workflows))
  test(`${d.name}: connected named-owner lifecycle retains evidence`, () => {
    const f = setup(),
      w = f.create(kind);
    for (const stage of d.steps) {
      f.advance(w);
      assert.equal(f.state.items[0].status, stage.status);
    }
    const done = f.state.items[0];
    assert.equal(done.status, "Resolved");
    assert.equal(done.versions.length, d.steps.length);
    assert.equal(done.history.length, d.steps.length + 1);
    assert.equal(f.care.episodes[0].owner, "reference-demo-care");
  });
test("unallocated patients, wrong institution and appointment without separate privilege are blocked", () => {
  const f = setup(),
    kind = "laboratory",
    owners = { care: "reference-demo-care", performer: "reference-demo-lab" };
  assert.throws(
    () =>
      f.send({
        type: "CREATE",
        kind,
        owners,
        assignmentId: owners.care,
        episodeId: "unallocated",
        title: "x",
        purpose: "x",
      }),
    /relationship/,
  );
  assert.throws(
    () =>
      hospitalChange(f.state, f.care, f.inst, {
        type: "CREATE",
        kind,
        owners,
        assignmentId: owners.care,
        institutionId: "foreign",
        operationId: "x",
      }),
    /another institution/,
  );
  f.inst.assignments.find((a) => a.id === owners.care).privileges[
    "Workflow: laboratory"
  ].decision = "Decline";
  assert.throws(
    () =>
      f.send({
        type: "CREATE",
        kind,
        owners,
        assignmentId: owners.care,
        episodeId: f.care.episodes[0].id,
        title: "x",
        purpose: "x",
      }),
    /separate action-specific/,
  );
  assert.equal(f.state.items.length, 0);
});
test("receiving decision cannot be performed by sender; refusal preserves care owner", () => {
  const f = setup(),
    w = f.create("laboratory");
  f.advance(w);
  assert.throws(() => f.advance(w, { assignmentId: w.sender }), /named owner/);
  f.send({
    type: "DECLINE",
    itemId: w.id,
    assignmentId: w.owners.performer,
    evidence: "Capacity unavailable",
  });
  assert.equal(f.state.items[0].status, "Declined");
  assert.equal(f.care.episodes[0].owner, w.sender);
  assert.throws(() => f.advance(w), /no open next step/);
});
test("returned work requires original sender revision and retains the refusal reason", () => {
  const f = setup(),
    w = f.create("medicine");
  f.advance(w);
  f.send({
    type: "RETURN",
    itemId: w.id,
    assignmentId: w.owners.pharmacy,
    evidence: "Clarify synthetic schedule",
  });
  assert.throws(() => f.advance(w), /revise/);
  f.send({
    type: "REVISE",
    itemId: w.id,
    assignmentId: w.sender,
    evidence: "Clarified synthetic schedule",
  });
  assert.equal(f.state.items[0].status, "Revised draft");
  assert.throws(
    () => f.advance(w, { assignmentId: w.owners.pharmacy }),
    /no responsibility/,
  );
  f.advance(w);
  assert.equal(f.state.items[0].status, "Confirmed order");
  f.advance(w);
  assert.equal(f.state.items[0].status, "Pharmacy reviewed");
  assert.ok(
    f.state.items[0].history.some(
      (e) => e.evidence === "Clarify synthetic schedule",
    ),
  );
});
test("amendment retains original evidence and reopens recipient review", () => {
  const f = setup(),
    w = f.create("laboratory");
  while (f.state.items[0].status !== "Resolved") f.advance(w);
  f.send({
    type: "AMEND",
    confirmed: true,
    itemId: w.id,
    assignmentId: w.owners.performer,
    evidence: "Corrected source reference",
  });
  assert.equal(f.state.items[0].status, "Released");
  assert.equal(f.state.items[0].versions.length, 8);
  f.advance(w);
  assert.equal(f.state.items[0].status, "Reviewed");
});
test("uncertain outcome blocks progression until reconciliation; same operation is idempotent", () => {
  const f = setup(),
    w = f.create("external");
  f.send({
    type: "UNCERTAIN",
    itemId: w.id,
    assignmentId: w.sender,
    evidence: "Operation original-1 has no confirmation",
  });
  assert.throws(() => f.advance(w), /Reconcile/);
  const event = {
    type: "RECONCILE",
    itemId: w.id,
    assignmentId: w.sender,
    evidence: "Authoritative receiver confirms not applied",
    institutionId: f.inst.id,
    operationId: "stable-reconciliation",
  };
  const once = hospitalChange(f.state, f.care, f.inst, event);
  assert.deepEqual(hospitalChange(once, f.care, f.inst, event), once);
  assert.throws(
    () =>
      hospitalChange(once, f.care, f.inst, { ...event, evidence: "different" }),
    /different work/,
  );
});
test("drafts remain bound to item and author and do not produce audit noise", () => {
  const f = setup(),
    w = f.create("laboratory");
  f.send({
    type: "DRAFT",
    itemId: w.id,
    assignmentId: w.sender,
    evidence: "Unfinished source check",
  });
  assert.equal(f.state.history.length, 1);
  assert.equal(
    f.state.drafts[`${w.id}:${w.sender}`],
    "Unfinished source check",
  );
  assert.equal(f.state.drafts[`${w.id}:${w.owners.performer}`], undefined);
});
test("revoked appointments lose scoped visibility and cannot complete pending work", () => {
  const f = setup(),
    w = f.create("laboratory");
  f.advance(w);
  f.inst.assignments.find((a) => a.id === w.owners.performer).status = "Ended";
  assert.equal(hospitalVisible(f.state, f.inst, w.owners.performer).length, 0);
  assert.throws(() => f.advance(w), /no responsibility/);
});
test("handover rebinds care follow-up, preserves requester and rejects unapproved receiver", () => {
  const f = setup(),
    w = f.create("laboratory");
  f.advance(w);
  assert.throws(
    () =>
      transferHospitalCare(
        f.state,
        f.inst,
        w.episodeId,
        w.sender,
        "reference-appt-1",
      ),
    /approval/,
  );
  const old = f.inst.assignments.find((a) => a.id === w.sender);
  f.inst.assignments.push({
    ...structuredClone(old),
    id: "new-care",
    staffId: "new",
  });
  const moved = transferHospitalCare(
    f.state,
    f.inst,
    w.episodeId,
    w.sender,
    "new-care",
  );
  assert.equal(moved.items[0].owners.care, "new-care");
  assert.equal(moved.items[0].requester, w.sender);
  assert.equal(hospitalVisible(moved, f.inst, w.sender).length, 0);
});
for (const config of ["compact", "specialist", "diagnostic", "network"])
  test(`${config}: fixture respects isolated configured services`, () => {
    const f = setup(config);
    assert.equal(f.care.episodes[0].id, "SYN-101");
    assert.ok(
      f.inst.assignments.every((a) =>
        f.inst.services.some(
          (s) => s.id === a.serviceId && s.delivery === "On site",
        ),
      ),
    );
    assert.equal(f.state.items.length, 0);
  });

test("discharge changes disposition while retaining pending diagnostic ownership", () => {
  const f = setup();
  const lab = f.create("laboratory");
  f.advance(lab);
  const w = f.create("discharge");
  f.advance(w);
  f.advance(w);
  const before = f.state;
  f.advance(w);
  const care = applyHospitalCareEffects(before, f.state, f.care, f.inst);
  assert.equal(care.episodes[0].status, "Discharged");
  assert.equal(
    care.episodes[0].discharge.pending[0].owner,
    lab.owners.performer,
  );
  assert.equal(care.episodes[0].owner, w.owners.care);
});
test("unsigned documentation blocks disposition without removing pending work", () => {
  const f = setup();
  const w = f.create("discharge");
  f.advance(w);
  f.advance(w);
  const before = f.state;
  f.advance(w);
  f.care.episodes[0].notes.push({ status: "Unsigned", author: w.owners.care });
  assert.throws(
    () => applyHospitalCareEffects(before, f.state, f.care, f.inst),
    /Unsigned/,
  );
  assert.equal(f.care.episodes[0].status, "In progress");
});
test("declined work returns to sender and needs an explicit alternative to close", () => {
  const f = setup(),
    w = f.create("laboratory");
  f.advance(w);
  f.send({
    type: "DECLINE",
    itemId: w.id,
    assignmentId: w.owners.performer,
    evidence: "Unavailable capacity",
  });
  assert.throws(
    () =>
      f.send({
        type: "RESOLVE_DECLINE",
        itemId: w.id,
        assignmentId: w.owners.performer,
        evidence: "No duty",
      }),
    /sending owner/,
  );
  f.send({
    type: "RESOLVE_DECLINE",
    itemId: w.id,
    assignmentId: w.sender,
    evidence:
      "Alternative synthetic request WORK-002 arranged; current care stays owned",
  });
  assert.equal(f.state.items[0].status, "Resolved");
  assert.equal(f.state.items[0].versions.length, 1);
  assert.equal(f.care.episodes[0].owner, w.sender);
});
