import { test } from "node:test";
import assert from "node:assert/strict";
import { initialOrganization } from "./organization.mjs";
import {
  initialCare,
  careChange,
  visibleEpisodes,
  mayDocument,
} from "./care.mjs";
let operation = 0;
function fixture(config = "reference") {
  const institution = initialOrganization().institutions[config];
  const primary =
    institution.assignments.find((a) => a.staffId === "alex") ||
    institution.assignments[0];
  const receiver = {
    ...primary,
    id: "receiver",
    staffId: "new",
    serviceId:
      config === "reference" ? institution.services[0].id : primary.serviceId,
  };
  institution.assignments.push(receiver);
  const change = (s, e) =>
    careChange(s, institution, {
      institutionId: config,
      operationId: `op-${++operation}`,
      ...e,
    });
  let care = change(initialCare(), {
    type: "ARRIVE",
    actor: "access",
    name: "Synthetic Arrival",
    identity: "Reported",
    serviceId: primary.serviceId,
    reason: "Synthetic purpose",
    kind: config === "diagnostic" ? "Diagnostic service" : "Clinical care",
  });
  const episodeId = care.episodes[0].id;
  care = change(care, {
    type: "ALLOCATE",
    actor: "coordinator",
    episodeId,
    assignmentId: primary.id,
    kind: "Accountable owner",
    scope: "Accountable episode responsibility",
  });
  const offer = (s, kind = "Transfer") =>
    change(s, {
      type: "OFFER",
      actor: "professional",
      episodeId,
      assignmentId: primary.id,
      receiverId: receiver.id,
      scope: "Specified continuing work",
      kind,
    });
  const respond = (s, decision = "Accepted", kind = "transfers") =>
    change(s, {
      type: "RESPOND",
      actor: "professional",
      episodeId,
      assignmentId: receiver.id,
      offerId: s.episodes[0][kind][0].id,
      decision,
      reason: "Synthetic reviewed decision",
    });
  return {
    institution,
    primary,
    receiver,
    change,
    care,
    episodeId,
    offer,
    respond,
  };
}
test("all five configurations support local arrival and actual professional allocation", () => {
  for (const config of [
    "reference",
    "compact",
    "specialist",
    "diagnostic",
    "network",
  ]) {
    const f = fixture(config);
    assert.equal(
      visibleEpisodes(f.care, f.institution, f.primary.id).length,
      1,
    );
    assert.equal(
      visibleEpisodes(f.care, f.institution, f.receiver.id).length,
      0,
    );
  }
});
test("temporary urgent identity permits arrival and retains a reconciliation task", () => {
  const f = fixture();
  const next = f.change(initialCare(), {
    type: "ARRIVE",
    actor: "access",
    identity: "Temporary identity",
    identityReason: "Registrar to reconcile",
    urgent: true,
    serviceId: f.primary.serviceId,
    reason: "Urgent presentation",
  });
  assert.equal(next.episodes[0].identity, "Temporary identity");
  assert.equal(next.episodes[0].name, "Unidentified person");
});
test("department membership alone does not reveal another person's patient", () => {
  const f = fixture("compact");
  assert.equal(f.primary.serviceId, f.receiver.serviceId);
  assert.deepEqual(visibleEpisodes(f.care, f.institution, f.receiver.id), []);
});
test("sending an offer does not expose the chart or change responsibility", () => {
  const f = fixture(),
    next = f.offer(f.care);
  assert.equal(next.episodes[0].owner, f.primary.id);
  assert.deepEqual(visibleEpisodes(next, f.institution, f.receiver.id), []);
});
test("accepted cross-service transfer moves owner and preserves history", () => {
  const f = fixture(),
    next = f.respond(f.offer(f.care));
  assert.equal(next.episodes[0].owner, f.receiver.id);
  assert.equal(next.episodes[0].serviceId, f.receiver.serviceId);
  assert.equal(visibleEpisodes(next, f.institution, f.primary.id).length, 0);
  assert.equal(next.episodes[0].transfers[0].sender, f.primary.id);
});
test("consultation acceptance adds a scope without transferring overall care", () => {
  const f = fixture(),
    next = f.respond(
      f.offer(f.care, "Consultation"),
      "Accepted",
      "consultations",
    );
  assert.equal(next.episodes[0].owner, f.primary.id);
  assert.equal(visibleEpisodes(next, f.institution, f.receiver.id).length, 1);
});
test("refusal retains sender, reason and unresolved duty", () => {
  const f = fixture(),
    next = f.respond(f.offer(f.care), "Declined");
  assert.equal(next.episodes[0].owner, f.primary.id);
  assert.equal(
    next.episodes[0].transfers[0].reason,
    "Synthetic reviewed decision",
  );
});
test("only the named current receiver can decide", () => {
  const f = fixture(),
    offered = f.offer(f.care);
  assert.throws(
    () =>
      f.change(offered, {
        type: "RESPOND",
        actor: "professional",
        episodeId: f.episodeId,
        assignmentId: f.primary.id,
        offerId: offered.episodes[0].transfers[0].id,
        decision: "Accepted",
        reason: "Wrong actor",
      }),
    /named receiver/,
  );
  f.receiver.status = "Ended";
  assert.throws(() => f.respond(offered), /approved professional/);
});
test("care relationship and action-specific approval remain separate", () => {
  const f = fixture();
  assert.equal(mayDocument(f.institution, f.primary.id), false);
  assert.throws(
    () =>
      f.change(f.care, {
        type: "NOTE",
        actor: "professional",
        assignmentId: f.primary.id,
        episodeId: f.episodeId,
        content: "Draft",
      }),
    /professional approval/,
  );
});
test("retained author draft blocks offered and late-accepted transfers", () => {
  const f = fixture();
  f.primary.privilege = {
    decision: "Approve with conditions",
    action: "Care documentation",
    until: "2026-12-31",
  };
  const offered = f.offer(f.care);
  const withDraft = f.change(offered, {
    type: "DRAFT",
    actor: "professional",
    assignmentId: f.primary.id,
    episodeId: f.episodeId,
    content: "Original author draft",
  });
  assert.throws(() => f.respond(withDraft), /unsigned/);
  assert.equal(
    withDraft.drafts[`${f.episodeId}:${f.primary.id}`].author,
    f.primary.id,
  );
  const saved = f.change(withDraft, {
    type: "NOTE",
    actor: "professional",
    assignmentId: f.primary.id,
    episodeId: f.episodeId,
    content: "Original author draft",
  });
  assert.throws(() => f.respond(saved), /unsigned/);
  const confirmed = f.change(saved, {
    type: "CONFIRM",
    actor: "professional",
    assignmentId: f.primary.id,
    episodeId: f.episodeId,
    noteSequence: 1,
    confirmed: true,
  });
  assert.equal(f.respond(confirmed).episodes[0].notes[0].author, f.primary.id);
});
test("operation replay has one effect and payload conflict is refused", () => {
  const f = fixture();
  const e = {
    type: "OFFER",
    actor: "professional",
    assignmentId: f.primary.id,
    episodeId: f.episodeId,
    receiverId: f.receiver.id,
    kind: "Transfer",
    scope: "Synthetic",
    operationId: "same",
  };
  const next = f.change(f.care, e);
  assert.equal(f.change(next, e), next);
  assert.throws(
    () => f.change(next, { ...e, scope: "Changed" }),
    /different work/,
  );
});
test("cross-institution actions and external local entry are refused", () => {
  const f = fixture("compact");
  assert.throws(
    () =>
      f.change(f.care, {
        type: "ARRIVE",
        actor: "access",
        institutionId: "reference",
      }),
    /another institution/,
  );
  assert.throws(
    () =>
      f.change(f.care, {
        type: "ARRIVE",
        actor: "access",
        serviceId: f.institution.services[1].id,
      }),
    /local receiving service/,
  );
});
test("a diagnostic appointment cannot silently take overall clinical care", () => {
  const f = fixture();
  const lab = f.institution.assignments.find(
    (a) => a.function === "Analytical work",
  );
  assert.throws(
    () =>
      f.change(f.care, {
        type: "OFFER",
        actor: "professional",
        assignmentId: f.primary.id,
        episodeId: f.episodeId,
        receiverId: lab.id,
        kind: "Transfer",
        scope: "Incorrect transfer",
      }),
    /function cannot/,
  );
});
test("supervised contribution keeps original author and requires its named supervisor", () => {
  const f = fixture();
  f.primary.privilege = {
    decision: "Approve with conditions",
    action: "Care documentation",
    until: "2026-12-31",
  };
  const trainee = {
    ...structuredClone(f.primary),
    id: "trainee",
    staffId: "new",
    function: "Supervised contribution",
    supervisor: f.primary.id,
  };
  f.institution.assignments.push(trainee);
  let care = f.change(f.care, {
    type: "ALLOCATE",
    actor: "coordinator",
    episodeId: f.episodeId,
    assignmentId: trainee.id,
    kind: "Contributing professional",
    scope: "Supervised documentation",
  });
  care = f.change(care, {
    type: "NOTE",
    actor: "professional",
    episodeId: f.episodeId,
    assignmentId: trainee.id,
    content: "Synthetic supervised note",
  });
  assert.throws(
    () =>
      f.change(care, {
        type: "CONFIRM",
        actor: "professional",
        episodeId: f.episodeId,
        assignmentId: trainee.id,
        noteSequence: 1,
        confirmed: true,
      }),
    /cannot self-confirm/,
  );
  care = f.change(care, {
    type: "SUPERVISE",
    actor: "professional",
    episodeId: f.episodeId,
    assignmentId: f.primary.id,
    noteSequence: 1,
    confirmed: true,
  });
  assert.equal(care.episodes[0].notes[0].author, trainee.id);
  assert.equal(care.episodes[0].notes[0].supervisor, f.primary.id);
  assert.equal(
    care.episodes[0].notes[0].status,
    "Simulated supervisory confirmation",
  );
});
