// Local, synthetic workflow model. It does not establish clinical authority.
import { activeAppointments, reviewDate } from "./organization.mjs";
export const initialCare = () => ({
  version: 1,
  episodes: [],
  history: [],
  operations: {},
  drafts: {},
});
export const serviceName = (institution, id) =>
  institution.services.find((s) => s.id === id)?.name || "Unavailable service";
export function appointment(institution, id) {
  const a = institution.assignments.find((a) => a.id === id);
  return (
    a && activeAppointments(institution, a.staffId).find((x) => x.id === id)
  );
}
export function careAppointments(institution) {
  return institution.assignments.filter(
    (a) =>
      appointment(institution, a.id) &&
      !["Administrative operations", "Service coordination"].includes(
        a.function,
      ),
  );
}
const canOwn = (episode, a) =>
  episode.kind === "Diagnostic service"
    ? ["Analytical work", "Diagnostic reporting"].includes(a.function)
    : a.function === "Clinical practice";
export function visibleEpisodes(care, institution, assignmentId) {
  if (!appointment(institution, assignmentId)) return [];
  return care.episodes.filter(
    (e) =>
      e.owner === assignmentId ||
      e.team.some((t) => t.assignmentId === assignmentId) ||
      e.consultations.some(
        (c) => c.receiver === assignmentId && c.status === "Accepted",
      ),
  );
}
export function mayDocument(institution, assignmentId) {
  const a = appointment(institution, assignmentId);
  const p = a?.privileges?.["Care documentation"] || a?.privilege;
  return (
    p?.decision === "Approve with conditions" &&
    p.action === "Care documentation" &&
    p.until >= reviewDate
  );
}
export function careChange(input, institution, event) {
  const e = event;
  if (e.institutionId !== institution.id)
    throw Error("This work belongs to another institution.");
  if (!e.operationId) throw Error("An operation reference is required.");
  const fingerprint = JSON.stringify(e);
  if (input.operations[e.operationId]) {
    if (input.operations[e.operationId] !== fingerprint)
      throw Error(
        "This operation reference was already used for different work.",
      );
    return input;
  }
  const care = structuredClone(input);
  const record = care.episodes.find((x) => x.id === e.episodeId);
  const requireRole = (role) => {
    if (e.actor !== role)
      throw Error("This action belongs to a separate authorised workspace.");
  };
  const receiver = (id) => {
    const a = appointment(institution, id);
    if (!a || !careAppointments(institution).some((x) => x.id === id))
      throw Error("A current approved professional appointment is required.");
    return a;
  };
  const text = (value, label) => {
    if (!value?.trim()) throw Error(`${label} is required.`);
    return value.trim();
  };
  const requireRecord = () => {
    if (!record)
      throw Error("This episode is unavailable in this institution.");
  };
  const unsigned = () =>
    record.notes.some((n) => n.status === "Unsigned") ||
    Object.values(care.drafts || {}).some(
      (d) => d.episodeId === record.id && d.content.trim(),
    );
  if (e.type === "ARRIVE") {
    requireRole("access");
    const service = institution.services.find(
      (s) =>
        s.id === e.serviceId &&
        s.status === "Active" &&
        s.delivery === "On site",
    );
    if (!service)
      throw Error(
        "Choose an active local receiving service. External services use a separate referral.",
      );
    if (!["Reported", "Verified", "Temporary identity"].includes(e.identity))
      throw Error("Record identity certainty.");
    if (e.identity === "Temporary identity")
      text(e.identityReason, "Identity reconciliation note");
    if (!e.urgent && !e.name?.trim())
      throw Error(
        "Enter a display name or use a temporary identity for urgent care.",
      );
    const id = `SYN-${101 + care.episodes.length}`;
    care.episodes.push({
      id,
      name: e.name?.trim() || "Unidentified person",
      identity: e.identity,
      identityReason: e.identityReason?.trim() || "",
      urgent: !!e.urgent,
      reason: text(e.reason, "Arrival purpose"),
      kind: e.kind === "Diagnostic service" ? e.kind : "Clinical care",
      serviceId: service.id,
      status: "Awaiting allocation",
      owner: null,
      team: [],
      consultations: [],
      transfers: [],
      notes: [],
      assessment: "Not recorded",
      history: [],
    });
  } else {
    requireRecord();
    if (e.type === "ALLOCATE") {
      requireRole("coordinator");
      const a = receiver(e.assignmentId);
      if (a.serviceId !== record.serviceId)
        throw Error(
          "Initial allocation must use the receiving service. Use a named handover to move responsibility.",
        );
      if (e.kind === "Accountable owner") {
        if (!canOwn(record, a))
          throw Error(
            "This appointment's function cannot own this type of episode.",
          );
        if (record.owner)
          throw Error(
            "Responsibility is already allocated. Use an accepted handover.",
          );
        record.owner = a.id;
        record.status = "In progress";
      } else {
        if (
          record.team.some((t) => t.assignmentId === a.id) ||
          record.owner === a.id
        )
          throw Error(
            "This professional already has a relationship to the episode.",
          );
        record.team.push({
          assignmentId: a.id,
          scope: text(e.scope, "Duty scope"),
        });
      }
      text(e.scope, "Duty scope");
    } else if (e.type === "IDENTIFY") {
      requireRole("access");
      record.name = text(e.name, "Reconciled display name");
      record.identity = "Verified";
      record.identityReason = text(e.reason, "Verification evidence");
    } else {
      requireRole("professional");
      receiver(e.assignmentId);
      const visible = visibleEpisodes(care, institution, e.assignmentId).some(
        (x) => x.id === record.id,
      );
      if (
        ["DRAFT", "NOTE", "ASSESS", "CONFIRM", "OFFER"].includes(e.type) &&
        !visible
      )
        throw Error(
          "No care-team or accepted service relationship for this episode.",
        );
      if (e.type === "DRAFT") {
        if (!mayDocument(institution, e.assignmentId))
          throw Error(
            "Separate professional approval for Care documentation is required.",
          );
        care.drafts ||= {};
        care.drafts[`${record.id}:${e.assignmentId}`] = {
          episodeId: record.id,
          author: e.assignmentId,
          content: e.content || "",
        };
        return care;
      } else if (e.type === "NOTE" || e.type === "ASSESS") {
        if (!mayDocument(institution, e.assignmentId))
          throw Error(
            "Separate professional approval for Care documentation is required.",
          );
        const content = text(e.content, "Documentation");
        record.notes.push({
          author: e.assignmentId,
          content,
          episodeId: record.id,
          status: "Unsigned",
          sequence: record.notes.length + 1,
        });
        delete care.drafts?.[`${record.id}:${e.assignmentId}`];
        if (e.type === "ASSESS") record.assessment = content;
      } else if (e.type === "CONFIRM") {
        if (
          appointment(institution, e.assignmentId).function ===
          "Supervised contribution"
        )
          throw Error(
            "A named supervisor must review this contribution; the trainee cannot self-confirm.",
          );
        if (!e.confirmed || !mayDocument(institution, e.assignmentId))
          throw Error(
            "Current authority and explicit review confirmation are required.",
          );
        const note = record.notes.find(
          (n) =>
            n.sequence === e.noteSequence &&
            n.author === e.assignmentId &&
            n.status === "Unsigned",
        );
        if (!note)
          throw Error(
            "Only the original author can confirm this unsigned version.",
          );
        note.status = "Simulated confirmation";
      } else if (e.type === "SUPERVISE") {
        if (
          !visible ||
          !e.confirmed ||
          !mayDocument(institution, e.assignmentId)
        )
          throw Error(
            "A current care relationship and explicit authorised supervisory review are required.",
          );
        const note = record.notes.find(
          (n) => n.sequence === e.noteSequence && n.status === "Unsigned",
        );
        const author =
          note && institution.assignments.find((a) => a.id === note.author);
        if (
          !author ||
          author.function !== "Supervised contribution" ||
          author.supervisor !== e.assignmentId ||
          author.id === e.assignmentId
        )
          throw Error(
            "Only the named supervisor can confirm this original contribution.",
          );
        note.status = "Simulated supervisory confirmation";
        note.supervisor = e.assignmentId;
      } else if (e.type === "OFFER") {
        if (record.owner !== e.assignmentId)
          throw Error(
            "Only the accountable owner can offer this responsibility.",
          );
        const target = receiver(e.receiverId);
        if (target.id === e.assignmentId)
          throw Error("Choose a different receiving appointment.");
        const scope = text(e.scope, "Handover or consultation scope");
        if (e.kind === "Transfer") {
          if (!canOwn(record, target))
            throw Error(
              "This appointment's function cannot receive overall responsibility for this episode.",
            );
          if (unsigned())
            throw Error(
              "Unsigned documentation remains. Retain the current owner and arrange authorised completion.",
            );
          if (record.transfers.some((t) => t.status === "Offered"))
            throw Error("A transfer is already awaiting a decision.");
          record.transfers.push({
            id: e.operationId,
            sender: e.assignmentId,
            receiver: target.id,
            targetService: target.serviceId,
            scope,
            status: "Offered",
          });
        } else {
          record.consultations.push({
            id: e.operationId,
            sender: e.assignmentId,
            receiver: target.id,
            targetService: target.serviceId,
            scope,
            status: "Offered",
          });
        }
      } else if (e.type === "RESPOND") {
        const transfer = record.transfers.find((t) => t.id === e.offerId);
        const offer =
          transfer || record.consultations.find((t) => t.id === e.offerId);
        if (
          !offer ||
          offer.receiver !== e.assignmentId ||
          offer.status !== "Offered"
        )
          throw Error("Only the named receiver can decide an open offer.");
        if (!["Accepted", "Declined"].includes(e.decision))
          throw Error("Choose an acceptance or refusal.");
        const a = receiver(e.assignmentId);
        if (e.decision === "Accepted" && a.serviceId !== offer.targetService)
          throw Error(
            "The receiving appointment has changed. Arrange a new offer.",
          );
        offer.reason = text(e.reason, "Decision reason");
        if (transfer && e.decision === "Accepted") {
          if (record.owner !== offer.sender)
            throw Error("Care responsibility has changed.");
          if (unsigned())
            throw Error(
              "New unsigned work prevents transfer; the sender retains responsibility.",
            );
          record.owner = offer.receiver;
          record.serviceId = offer.targetService;
        }
        offer.status = e.decision;
      } else throw Error("Unknown care action.");
    }
    if (e.type !== "DRAFT")
      record.history.push({
        type: e.type,
        actor: e.assignmentId || e.actor,
        reason: e.reason || e.scope || "",
        sequence: record.history.length + 1,
      });
  }
  care.history.push({
    type: e.type,
    institution: institution.id,
    episode: record?.id || care.episodes.at(-1).id,
    actor: e.assignmentId || e.actor,
    sequence: care.history.length + 1,
  });
  care.operations[e.operationId] = fingerprint;
  return care;
}
