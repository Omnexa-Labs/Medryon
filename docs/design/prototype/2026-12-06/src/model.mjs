import { initialOrganization } from "./organization.mjs";
export const storageKey = "medryon-design-v1";
export function newCase(patient = "SYN-001") {
  return {
    request: {
      id: "REQ-" + patient,
      patient,
      status: "Draft",
      service: "Laboratory services",
      question: "",
      owner: "General Medicine",
    },
    handover: { status: "Not offered", owner: "General Medicine" },
    signed: false,
  };
}
export function caseState(state, patient = "SYN-001") {
  return { ...state, ...(state.cases[patient] || newCase(patient)) };
}
export function initial() {
  const c = newCase();
  return {
    version: 2,
    organization: initialOrganization(),
    drafts: {},
    ...c,
    cases: { "SYN-001": c },
    forms: {},
    revoked: false,
    events: [],
  };
}
export function transition(state, event) {
  const s = structuredClone(state);
  const { type, actor, patient = "SYN-001" } = event;
  Object.assign(s, s.cases[patient] || newCase(patient));
  if (s.revoked && !["RESTORE", "RECONCILE"].includes(type))
    throw Error("Working access has changed. Protected work is retained.");
  if (type === "DRAFT") {
    if (actor !== "clinical") throw Error("Clinical appointment required");
    s.drafts[patient] = { text: event.text, author: "Dr Alex Morgan", patient };
  }
  if (type === "REQUEST") {
    if (actor !== "clinical") throw Error("Requesting authority required");
    if (!event.question?.trim())
      throw Error("Enter a service question before submitting.");
    if (s.request.status !== "Draft") return state;
    s.request = {
      ...s.request,
      status: event.uncertain ? "Delivery unconfirmed" : "Awaiting response",
      question: event.question,
      service: event.service || s.request.service,
    };
  }
  if (type === "ACCEPT_SERVICE") {
    if (actor !== "laboratory")
      throw Error("Receiving service authority required");
    if (s.request.status !== "Awaiting response")
      throw Error("A confirmed request must be received first.");
    s.request.status = "Accepted";
    s.request.serviceOwner = "Laboratory service";
  }
  if (type === "RELEASE") {
    if (actor !== "laboratory" || s.request.status !== "Accepted")
      throw Error("Accepted analytical work and reporting authority required");
    s.request.status = "Report released";
  }
  if (type === "REVIEW") {
    if (actor !== "clinical" || s.request.status !== "Report released")
      throw Error(
        "A released report must be reviewed by its clinical recipient",
      );
    s.request.status = "Reviewed";
  }
  if (type === "OFFER") {
    if (actor !== "clinical") throw Error("Sending authority required");
    s.handover.status = "Awaiting acceptance";
  }
  if (type === "ACCEPT_HANDOVER") {
    if (actor !== "receiving" || s.handover.status !== "Awaiting acceptance")
      throw Error("Named receiver must review an offered responsibility");
    s.handover = { status: "Accepted", owner: "Receiving care team" };
  }
  if (type === "SIGN") {
    if (actor !== "clinical" || !event.confirmed)
      throw Error(
        "Review the current version and confirm before simulated sign-off",
      );
    s.signed = true;
  }
  if (type === "REVOKE") s.revoked = true;
  if (type === "RESTORE") s.revoked = false;
  if (type === "RECONCILE") {
    if (actor !== "technical")
      throw Error("Technical reconciliation authority required");
    if (s.request.status !== "Delivery unconfirmed")
      throw Error("No uncertain request to reconcile");
    s.request.status = "Awaiting response";
  }
  s.cases[patient] = {
    request: s.request,
    handover: s.handover,
    signed: s.signed,
  };
  s.events.push({ type, actor, patient, sequence: s.events.length + 1 });
  return s;
}
export function readState(storage) {
  try {
    const s = JSON.parse(storage.getItem(storageKey));
    if (s && !s.organization) s.organization = initialOrganization();
    if (
      s?.version === 1 &&
      s.drafts &&
      s.request &&
      s.handover &&
      Array.isArray(s.events)
    )
      return {
        ...s,
        version: 2,
        forms: {},
        cases: {
          "SYN-001": {
            request: { ...s.request, patient: "SYN-001" },
            handover: s.handover,
            signed: s.signed,
          },
        },
      };
    return s?.version === 2 &&
      s.cases &&
      s.forms &&
      s.drafts &&
      s.request &&
      s.handover &&
      Array.isArray(s.events)
      ? s
      : initial();
  } catch {
    return initial();
  }
}
