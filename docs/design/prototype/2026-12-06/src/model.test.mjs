import { test } from "node:test";
import assert from "node:assert/strict";
import { initial, transition as t, readState } from "./model.mjs";
const request = (s) =>
  t(s, {
    type: "REQUEST",
    actor: "clinical",
    question: "Synthetic diagnostic question",
  });
test("drafts remain bound to original patient and author", () => {
  const s = t(initial(), { type: "DRAFT", actor: "clinical", text: "A draft" });
  assert.equal(s.drafts["SYN-001"].patient, "SYN-001");
  assert.equal(s.drafts["SYN-002"], undefined);
});
test("service acceptance does not transfer overall care", () => {
  const s = t(request(initial()), {
    type: "ACCEPT_SERVICE",
    actor: "laboratory",
  });
  assert.equal(s.handover.owner, "General Medicine");
  assert.equal(s.request.serviceOwner, "Laboratory service");
});
test("repeat submission keeps one request and one event", () => {
  const s = request(initial());
  assert.equal(request(s), s);
  assert.equal(s.events.length, 1);
});
test("unconfirmed delivery blocks analysis until reconciled", () => {
  let s = t(initial(), {
    type: "REQUEST",
    actor: "clinical",
    question: "Test",
    uncertain: true,
  });
  assert.throws(() => t(s, { type: "ACCEPT_SERVICE", actor: "laboratory" }));
  s = t(s, { type: "RECONCILE", actor: "technical" });
  assert.equal(s.request.status, "Awaiting response");
});
test("handover retains sender until named receiver accepts", () => {
  let s = t(initial(), { type: "OFFER", actor: "clinical" });
  assert.equal(s.handover.owner, "General Medicine");
  assert.throws(() => t(s, { type: "ACCEPT_HANDOVER", actor: "clinical" }));
  s = t(s, { type: "ACCEPT_HANDOVER", actor: "receiving" });
  assert.equal(s.handover.owner, "Receiving care team");
});
test("report release and clinical review remain separate", () => {
  let s = t(request(initial()), {
    type: "ACCEPT_SERVICE",
    actor: "laboratory",
  });
  s = t(s, { type: "RELEASE", actor: "laboratory" });
  assert.equal(s.request.status, "Report released");
  s = t(s, { type: "REVIEW", actor: "clinical" });
  assert.equal(s.request.status, "Reviewed");
});
test("revoked access preserves but prevents draft writes", () => {
  let s = t(initial(), { type: "DRAFT", actor: "clinical", text: "Retain me" });
  s = t(s, { type: "REVOKE", actor: "reviewer" });
  assert.throws(() =>
    t(s, { type: "DRAFT", actor: "clinical", text: "overwrite" }),
  );
  assert.equal(s.drafts["SYN-001"].text, "Retain me");
});
test("signoff requires confirmation and current actor", () => {
  assert.throws(() => t(initial(), { type: "SIGN", actor: "clinical" }));
  assert.throws(() =>
    t(initial(), { type: "SIGN", actor: "admin", confirmed: true }),
  );
});
test("corrupted local data falls back without crashing", () => {
  assert.deepEqual(readState({ getItem: () => "{bad" }), initial());
});
test("requests and responsibility stay with their original patient", () => {
  let s = request(initial());
  s = t(s, { type: "OFFER", actor: "clinical", patient: "SYN-002" });
  assert.equal(s.cases["SYN-001"].request.status, "Awaiting response");
  assert.equal(s.cases["SYN-002"].request.status, "Draft");
  assert.equal(s.cases["SYN-001"].handover.status, "Not offered");
  assert.equal(s.cases["SYN-002"].handover.status, "Awaiting acceptance");
});
test("delivery reconciliation stays within technical authority", () => {
  const s = t(initial(), {
    type: "REQUEST",
    actor: "clinical",
    question: "Synthetic question",
    uncertain: true,
  });
  assert.throws(() => t(s, { type: "RECONCILE", actor: "clinical" }));
  assert.equal(
    t(s, { type: "RECONCILE", actor: "technical" }).request.status,
    "Awaiting response",
  );
});
