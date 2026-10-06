import { afterEach, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Registration } from "@/features/patients/registration";
import { PatientList } from "@/features/patients/patient-list";
import { PatientDetail } from "@/features/patients/patient-detail";
import { QueueBoard } from "@/features/frontdoor/queue";
import { TriageSummary } from "@/features/frontdoor/triage";
import { IdentityPanel } from "@/features/frontdoor/identity-panel";
import type {
  IdentityDetail,
  QueueItem,
  Triage,
} from "@/features/frontdoor/types";
import type { Chart, Membership, Patient, Visit } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
import { permitted } from "@/server/policy";

const id = "22222222-2222-4222-8222-222222222222";
const other = "33333333-3333-4333-8333-333333333333";
afterEach(() => vi.restoreAllMocks());
function ops(result: unknown = { resource: { id } }) {
  return {
    execute: vi.fn().mockResolvedValue(result),
    retry: vi.fn(),
    busy: false,
    uncertain: false,
    error: "",
  } as unknown as OperationRunner;
}
function respond(...bodies: unknown[]) {
  const fetch = vi.spyOn(globalThis, "fetch");
  for (const body of bodies)
    fetch.mockResolvedValueOnce(new Response(JSON.stringify(body)));
  return fetch;
}
const summary = {
  id: other,
  mrn: "OLD-1",
  display_name: "Ama Synthetic",
  date_of_birth: "1990-02-03",
  sex: "female",
  identity_certainty: "patient_reported",
  record_status: "active",
};
const patient = {
  ...summary,
  id,
  mrn: "NEW-1",
  version: 4,
  type: "patient",
  facility_id: id,
  chart_revision: 1,
} as Patient;
const visit = {
  id: "visit",
  version: 2,
  patient_id: id,
  status: "registered",
  service: "outpatient",
  reason: "Synthetic reason",
  registered_at: new Date(Date.now() - 125 * 60000).toISOString(),
  arrival_mode: "walk_in",
  acuity: null,
} as Visit;
const triage = {
  id: "triage",
  visit_id: "visit",
  revision: 1,
  chief_complaint: "Synthetic complaint",
  duration: "2 days",
  acuity: "urgent",
  acuity_reason: "",
  consciousness: "alert",
  pain_score: 4,
  red_flags: "",
  population_note: "",
  performer_name: "Synthetic nurse",
  performer_role: "nurse",
  recorded_at: "2026-01-01T10:00:00Z",
} as Triage;
const nurse: Membership = {
  id: "nurse",
  role: "nurse",
  service: "outpatient",
  version: 1,
  privileges: ["queue.read", "triage.record", "visit.close"],
};

async function fillRegistration(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Patient name"), "Ama Synthetic");
  await user.type(screen.getByLabelText("Local MRN"), "NEW-1");
  await user.type(
    screen.getByLabelText("Phone number, if available"),
    "0240000000",
  );
}

it("creates a record directly only when the server finds no similar record", async () => {
  const fetch = respond({ items: [], truncated: false });
  const operations = ops({ resource: patient }),
    created = vi.fn(),
    user = userEvent.setup();
  render(
    <Registration
      operations={operations}
      scope="tab"
      onCreated={created}
      onCancel={vi.fn()}
      onExisting={vi.fn()}
    />,
  );
  await fillRegistration(user);
  await user.click(
    screen.getByRole("button", { name: "Check and create local record" }),
  );
  await waitFor(() => expect(created).toHaveBeenCalledWith(patient));
  // Names and identifiers are compared through a request body, not a URL.
  expect(fetch.mock.calls[0][0]).toBe("/api/facilityos/patients/matches");
  expect(JSON.parse(fetch.mock.calls[0][1]!.body as string)).toEqual({
    display_name: "Ama Synthetic",
    date_of_birth: null,
    identifiers: [{ system: "phone", value: "0240000000" }],
  });
  expect(operations.execute).toHaveBeenCalledWith(
    "patients",
    expect.objectContaining({
      acknowledged_candidates: [],
      duplicate_review_reason: "",
      sex: "unknown",
    }),
  );
});

it("shows similar records and requires a reason before a separate record", async () => {
  respond(
    {
      items: [{ patient: summary, reasons: ["name_and_phone"] }],
      truncated: false,
    },
    {
      items: [{ patient: summary, reasons: ["name_and_phone"] }],
      truncated: false,
    },
  );
  const operations = ops({ resource: patient }),
    existing = vi.fn(),
    user = userEvent.setup();
  render(
    <Registration
      operations={operations}
      scope="tab"
      onCreated={vi.fn()}
      onCancel={vi.fn()}
      onExisting={existing}
    />,
  );
  await fillRegistration(user);
  await user.click(
    screen.getByRole("button", { name: "Check and create local record" }),
  );
  const warning = await screen.findByRole("region", {
    name: "Possible duplicates",
  });
  expect(
    within(warning).getByText("Same name and phone number"),
  ).toBeInTheDocument();
  expect(operations.execute).not.toHaveBeenCalled();
  await user.click(
    screen.getByRole("button", { name: "Create a separate record" }),
  );
  expect(operations.execute).not.toHaveBeenCalled();
  // Editing a compared detail discards the stale comparison.
  await user.type(screen.getByLabelText("Patient name"), " Mensah");
  expect(screen.queryByRole("region")).not.toBeInTheDocument();
  await user.click(
    screen.getByRole("button", { name: "Check and create local record" }),
  );
  await user.type(
    await screen.findByLabelText("Why is a new record needed?"),
    "Different person with the same family phone",
  );
  await user.click(
    screen.getByRole("button", { name: "Create a separate record" }),
  );
  expect(operations.execute).toHaveBeenCalledWith(
    "patients",
    expect.objectContaining({
      acknowledged_candidates: [other],
      duplicate_review_reason: "Different person with the same family phone",
    }),
  );
  await user.click(screen.getByRole("button", { name: "Open this record" }));
  expect(existing).toHaveBeenCalledWith(summary);
});

it("does not create a record when the duplicate check fails or is incomplete", async () => {
  vi.spyOn(globalThis, "fetch")
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ items: [], truncated: true })),
    );
  const operations = ops(),
    user = userEvent.setup();
  render(
    <Registration
      operations={operations}
      scope="tab"
      onCreated={vi.fn()}
      onCancel={vi.fn()}
      onExisting={vi.fn()}
    />,
  );
  await fillRegistration(user);
  const submit = screen.getByRole("button", {
    name: "Check and create local record",
  });
  await user.click(submit);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /response was lost/,
  );
  await user.click(submit);
  await waitFor(() =>
    expect(screen.getByRole("alert")).toHaveTextContent(/Many similar records/),
  );
  expect(operations.execute).not.toHaveBeenCalled();
});

it("searches the server directory instead of filtering loaded rows", async () => {
  const find = vi.fn(),
    clear = vi.fn(),
    user = userEvent.setup();
  const props = {
    patients: [patient],
    selected: null,
    onSelect: vi.fn(),
    search: "a",
    onSearch: vi.fn(),
    canRegister: true,
    onRegister: vi.fn(),
    more: false,
    onMore: vi.fn(),
    busy: false,
    onFind: find,
    onClear: clear,
  };
  const { rerender } = render(<PatientList {...props} results={false} />);
  await user.click(screen.getByRole("button", { name: "Search" }));
  expect(find).not.toHaveBeenCalled();
  rerender(<PatientList {...props} search="ama" results={false} />);
  await user.click(screen.getByRole("button", { name: "Search" }));
  expect(find).toHaveBeenCalledOnce();
  rerender(<PatientList {...props} patients={[]} search="ama" results />);
  expect(screen.getByText("No matching patients.")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Clear" }));
  expect(clear).toHaveBeenCalledOnce();
});

it("groups the queue, triages with the visit revision and reloads", async () => {
  const waiting: QueueItem = { visit, patient: summary, triage: null };
  const assessed: QueueItem = {
    visit: { ...visit, id: "visit-2", acuity: "urgent" },
    patient: { ...summary, id, display_name: "Kofi Synthetic", mrn: "OLD-2" },
    triage: { ...triage, visit_id: "visit-2" },
  };
  const fetch = respond(
    { items: [assessed, waiting], next_cursor: null },
    { items: [assessed], next_cursor: null },
  );
  const operations = ops(),
    opened = vi.fn(),
    user = userEvent.setup();
  render(
    <QueueBoard
      scope="tab"
      member={nurse}
      operations={operations}
      onOpen={opened}
    />,
  );
  expect(
    await screen.findByRole("heading", { name: "Awaiting triage (1)" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "Triaged, awaiting a clinician (1)" }),
  ).toBeInTheDocument();
  expect(screen.getAllByText(/waiting 2 h 5 min/)).toHaveLength(2);
  expect(screen.getByText("Synthetic complaint")).toBeInTheDocument();
  // A nurse cannot accept clinical responsibility.
  expect(
    screen.queryByRole("button", { name: "Take responsibility" }),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Triage" }));
  await user.type(screen.getByLabelText("Main complaint"), "Fever");
  await user.type(screen.getByLabelText("Duration"), "1 day");
  await user.selectOptions(
    screen.getByLabelText("Triage category"),
    "emergency",
  );
  await user.selectOptions(
    screen.getByLabelText("Level of consciousness"),
    "voice",
  );
  await user.click(screen.getByRole("button", { name: "Save triage" }));
  expect(operations.execute).toHaveBeenCalledWith(
    "visits/visit/triage",
    {
      chief_complaint: "Fever",
      duration: "1 day",
      acuity: "emergency",
      acuity_reason: "",
      consciousness: "voice",
      pain_score: null,
      red_flags: "",
      population_note: "",
    },
    2,
  );
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  await user.click(screen.getByRole("button", { name: "Left or cancelled" }));
  await user.type(screen.getByLabelText("Reason"), "Not in waiting area");
  await user.click(screen.getByRole("button", { name: "Record outcome" }));
  expect(operations.execute).toHaveBeenLastCalledWith(
    "visits/visit-2/close",
    { outcome: "left_unseen", reason: "Not in waiting area" },
    2,
  );
});

it("lets an eligible clinician take a waiting patient and opens the record", async () => {
  const item: QueueItem = {
    visit: { ...visit, acuity: "routine" },
    patient: summary,
    triage,
  };
  respond(
    { items: [item], next_cursor: null },
    { items: [], next_cursor: null },
  );
  const operations = ops(),
    opened = vi.fn(),
    user = userEvent.setup();
  render(
    <QueueBoard
      scope="tab"
      member={{
        ...nurse,
        role: "clinician",
        privileges: ["queue.read", "visit.claim"],
      }}
      operations={operations}
      onOpen={opened}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: "Take responsibility" }),
  );
  expect(operations.execute).toHaveBeenCalledWith("visits/visit/claim", {}, 2);
  await waitFor(() => expect(opened).toHaveBeenCalledWith(summary));
  // Without the privilege, closing a visit unseen is not offered to a clinician.
  expect(
    screen.queryByRole("button", { name: "Left or cancelled" }),
  ).not.toBeInTheDocument();
});

it("clears the queue when it can no longer be read", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
    new Response(JSON.stringify({ error: { code: "membership_inactive" } }), {
      status: 403,
    }),
  );
  render(
    <QueueBoard
      scope="tab"
      member={{ ...nurse, role: "registrar", privileges: [] }}
      operations={ops()}
      onOpen={vi.fn()}
    />,
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Your facility access is no longer active.",
  );
  expect(screen.getAllByText("No patients.")).toHaveLength(2);
});

it("requires a reason to reassess and keeps the earlier assessment visible", async () => {
  const operations = ops(),
    user = userEvent.setup();
  const second = {
    ...triage,
    id: "triage-2",
    revision: 2,
    acuity: "emergency",
    acuity_reason: "Deteriorated",
  };
  render(
    <TriageSummary
      triage={[triage, second]}
      visit={{ ...visit, acuity: "emergency", status: "active" }}
      canRecord
      operations={operations}
    />,
  );
  expect(screen.getByText(/assessment 2 of 2/)).toBeInTheDocument();
  expect(screen.getByText(/Earlier assessment 1: Urgent/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Reassess" }));
  expect(screen.getByLabelText("Reason for reassessment")).toBeRequired();
  expect(screen.getByLabelText("Main complaint")).toHaveValue(
    "Synthetic complaint",
  );
  // The earlier category is never preselected for the new assessment.
  expect(screen.getByLabelText("Triage category")).toHaveValue("");
});

it("offers no triage entry on a closed visit or without the privilege", () => {
  const { rerender } = render(
    <TriageSummary
      triage={[]}
      visit={{ ...visit, status: "left_unseen" }}
      canRecord
      operations={ops()}
    />,
  );
  expect(screen.getByText("No triage recorded for this visit.")).toBeVisible();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  rerender(
    <TriageSummary
      triage={[]}
      visit={visit}
      canRecord={false}
      operations={ops()}
    />,
  );
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("records identifiers and identity decisions against the versions that were read", async () => {
  const detail: IdentityDetail = {
    patient: { ...patient, version: 9 },
    identifiers: [
      {
        id: "identifier",
        version: 1,
        type: "patient_identifier",
        facility_id: id,
        patient_id: id,
        system: "phone",
        value: "0240000000",
        status: "active",
        recorded_at: "2026-01-01T10:00:00Z",
        retired_at: null,
        retired_reason: "",
      },
    ],
    reviews: [
      {
        id: "review",
        version: 3,
        type: "identity_review",
        facility_id: id,
        patient_id: id,
        candidate_id: other,
        reasons: ["identifier"],
        opened_reason: "Night registration",
        opened_at: "2026-01-01T10:00:00Z",
        status: "open",
        surviving_id: null,
        history: [],
        other: summary,
      },
    ],
  };
  const fetch = respond(detail, detail, detail, detail);
  const operations = ops(),
    user = userEvent.setup();
  render(
    <IdentityPanel patient={patient} scope="tab" operations={operations} />,
  );
  expect(
    await screen.findByText("Awaiting an identity decision"),
  ).toBeInTheDocument();
  expect(fetch.mock.calls[0][0]).toBe(
    `/api/facilityos/patients/${id}/identity`,
  );
  await user.selectOptions(
    screen.getByLabelText("Identifier type"),
    "national_id",
  );
  await user.type(screen.getByLabelText("Identifier value"), "GHA-1");
  await user.click(screen.getByRole("button", { name: "Add identifier" }));
  expect(operations.execute).toHaveBeenLastCalledWith(
    `patients/${id}/identifiers`,
    { system: "national_id", value: "GHA-1" },
    9,
  );
  await user.click(screen.getByRole("button", { name: "Retire" }));
  await user.type(
    screen.getByLabelText("Reason for retiring this identifier"),
    "Wrong number",
  );
  await user.click(screen.getByRole("button", { name: "Confirm retirement" }));
  expect(operations.execute).toHaveBeenLastCalledWith(
    "patient-identifiers/identifier/retire",
    { reason: "Wrong number" },
    1,
  );
  await user.selectOptions(
    screen.getByLabelText("Decision"),
    "Same person: continue with OLD-1",
  );
  await user.type(screen.getByLabelText("Evidence or reason"), "Same card");
  await user.click(
    screen.getByRole("button", { name: "Record identity decision" }),
  );
  expect(operations.execute).toHaveBeenLastCalledWith(
    "identity-reviews/review/resolve",
    { decision: "duplicate", surviving_id: other, reason: "Same card" },
    3,
  );
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(4));
});

it("warns the care team that another record may hold unmerged facts", () => {
  const chart = {
    patient,
    visits: [{ ...visit, status: "active" }],
    scopes: [],
    encounters: [],
    observations: [],
    drafts: [],
    signed_notes: [],
    tasks: [],
    triage: [triage],
    identity: {
      record_status: "active",
      related_records: [{ status: "open", mrn: "OLD-1" }],
    },
    freshness: { chart_revision: 1, authority: "a", read_at: "" },
  } as Chart;
  render(
    <PatientDetail
      patient={patient}
      visits={chart.visits}
      chart={chart}
      roster={[]}
      services={[]}
      member={nurse}
      operations={ops()}
      sessionScope="tab"
    />,
  );
  expect(screen.getByRole("status")).toHaveTextContent(
    /Record OLD-1 may be the same person.*do not appear here/,
  );
  expect(screen.getByText(/Synthetic complaint/)).toBeInTheDocument();
});

it("exposes exactly the front-door routes through the BFF", () => {
  for (const [path, method] of [
    [["patients", "search"], "POST"],
    [["patients", "matches"], "POST"],
    [["patients", id, "identity"], "GET"],
    [["patients", id, "identifiers"], "POST"],
    [["patient-identifiers", id, "retire"], "POST"],
    [["identity-reviews", id, "resolve"], "POST"],
    [["queue"], "GET"],
    [["visits", id, "triage"], "POST"],
    [["visits", id, "claim"], "POST"],
    [["visits", id, "close"], "POST"],
  ] as [string[], string][])
    expect(permitted(path, method)).toBe(`/v1/facilityos/${path.join("/")}`);
  for (const [path, method] of [
    [["patients", "search"], "GET"],
    [["patients", "merge"], "POST"],
    [["queue"], "POST"],
    [["identity-reviews", id], "GET"],
    [["patients", id, "identity"], "POST"],
    [["visits", id, "triage"], "GET"],
  ] as [string[], string][])
    expect(permitted(path, method)).toBeNull();
});
