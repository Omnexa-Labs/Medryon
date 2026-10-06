import { afterEach, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MedappLink } from "@/features/frontdoor/medapp-link";
import { NotificationBell } from "@/features/notifications/notification-bell";
import { PatientAppointments } from "@/features/scheduling/patient-appointments";
import { SessionBoard } from "@/features/scheduling/session-board";
import { OrdersPanel } from "@/features/orders/orders-panel";
import {
  LabOrder,
  ReportedOrder,
  type LabItem,
} from "@/features/laboratory/lab-workspace";
import { ServiceInbox } from "@/features/care/service-inbox";
import { QueueBoard } from "@/features/frontdoor/queue";
import { FactEvidence } from "@/features/chart/fact-history";
import type { ChartFact } from "@/features/chart/types";
import type { PatientLink, QueueItem } from "@/features/frontdoor/types";
import type {
  Chart,
  Escalation,
  LabResult,
  Membership,
  Order,
  Patient,
  Visit,
} from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
import { permitted } from "@/server/policy";

const id = "55555555-5555-4555-8555-555555555555";
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
function ops(result: unknown = { resource: {} }) {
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
const patient = {
  id,
  version: 7,
  mrn: "P-1",
  display_name: "Synthetic Patient",
  record_status: "active",
  identity_certainty: "patient_reported",
} as Patient;
const member = (role: string, privileges: string[]): Membership => ({
  id: "me",
  role,
  service: "outpatient",
  version: 1,
  privileges,
});
const later = new Date(Date.now() + 3600000).toISOString();
const end = new Date(Date.now() + 4 * 3600000).toISOString();
const session = (key: string, booked = 0) => ({
  id: key,
  version: 2,
  service: "outpatient",
  starts_at: later,
  ends_at: end,
  capacity: 3,
  booked,
  remaining: 3 - booked,
  status: "open",
  note: "",
});
const order = {
  id: "order",
  version: 1,
  visit_id: "visit",
  test_name: "Full blood count",
  priority: "urgent",
  specimen_type: "Venous blood",
  clinical_note: "",
  performing_service: "laboratory",
  owner_id: "me",
  status: "requested",
  requested_at: "2026-01-01T10:00:00Z",
  ended_reason: "",
} as Order;
const value = {
  analyte: "Haemoglobin",
  value: "6.1",
  unit: "g/dL",
  reference_range: "12-16",
  flag: "critical",
};

it("shows a link code once and ends a link with a reason", async () => {
  const operations = ops({ resource: {}, link_code: "ABCDE23456" }),
    done = vi.fn(),
    user = userEvent.setup();
  const { rerender } = render(
    <MedappLink
      patient={patient}
      links={[]}
      operations={operations}
      onDone={done}
    />,
  );
  expect(
    screen.getByText(/does not need a MedAPP account/),
  ).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Create link code" }));
  expect(operations.execute).toHaveBeenCalledWith(
    `patients/${id}/medapp-link`,
    {},
    7,
  );
  expect(await screen.findByRole("status")).toHaveTextContent("ABCDE23456");
  const active = {
    id: "link",
    version: 2,
    status: "active",
    confirmed_at: "2026-01-01T10:00:00Z",
    expires_at: later,
  } as PatientLink;
  rerender(
    <MedappLink
      patient={patient}
      links={[active]}
      operations={operations}
      onDone={done}
    />,
  );
  expect(screen.getByText(/Nothing is imported or shared/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "End link" }));
  await user.type(
    screen.getByLabelText("Reason for ending the link"),
    "Wrong record",
  );
  await user.click(screen.getByRole("button", { name: "Confirm end of link" }));
  expect(operations.execute).toHaveBeenLastCalledWith(
    "patient-links/link/end",
    { reason: "Wrong record" },
    2,
  );
});

it("polls unread notices, shows no patient detail and marks one read", async () => {
  const notice = {
    id: "n1",
    version: 1,
    category: "critical_result",
    service: "outpatient",
    created_at: "2026-01-01T10:00:00Z",
  };
  const fetch = respond(
    { items: [notice], unread: 1 },
    { resource: {} },
    { items: [], unread: 0 },
  );
  const user = userEvent.setup();
  render(<NotificationBell scope="tab" />);
  await user.click(await screen.findByRole("button", { name: "Notices (1)" }));
  expect(
    screen.getByText(/A critical result needs review in outpatient/),
  ).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Mark as read" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Notices" })).toBeInTheDocument(),
  );
  const [url, init] = fetch.mock.calls[1];
  expect(url).toBe("/api/facilityos/notifications/n1/read");
  expect(new Headers(init!.headers).get("If-Match")).toBe("1");
  expect(screen.getByText("No unread notices.")).toBeInTheDocument();
});

it("books, checks in and moves an appointment against the versions read", async () => {
  const appointment = {
    id: "a1",
    version: 4,
    session_id: "s1",
    service: "outpatient",
    reason: "Review",
    status: "booked",
    ended_reason: "",
    session: session("s1", 3),
  };
  const sessions = {
    items: [session("s1", 3), session("s2")],
    next_cursor: null,
  };
  const appointments = { items: [appointment], next_cursor: null };
  respond(
    sessions,
    appointments,
    sessions,
    appointments,
    sessions,
    appointments,
  );
  const operations = ops(),
    user = userEvent.setup();
  render(
    <PatientAppointments
      patient={patient}
      scope="tab"
      operations={operations}
    />,
  );
  await user.click(await screen.findByRole("button", { name: "Check in" }));
  expect(operations.execute).toHaveBeenLastCalledWith(
    "appointments/a1/check-in",
    {},
    4,
  );
  await user.click(screen.getByRole("button", { name: "Move" }));
  const target = screen.getByLabelText("New session");
  // The appointment's own session is not offered as a destination.
  expect(within(target).getAllByRole("option")).toHaveLength(2);
  await user.selectOptions(target, "s2");
  await user.type(screen.getByLabelText("Reason"), "Asked for later");
  await user.click(screen.getByRole("button", { name: "Confirm" }));
  expect(operations.execute).toHaveBeenLastCalledWith(
    "appointments/a1/reschedule",
    { session_id: "s2", reason: "Asked for later" },
    4,
  );
  await user.selectOptions(
    await screen.findByLabelText("Clinic session"),
    "s2",
  );
  await user.type(screen.getByLabelText("Reason for appointment"), "Follow-up");
  await user.click(screen.getByRole("button", { name: "Book appointment" }));
  expect(operations.execute).toHaveBeenLastCalledWith(
    "appointments",
    { patient_id: id, session_id: "s2", reason: "Follow-up" },
    undefined,
  );
});

it("lists sessions with places left and closes one with its version", async () => {
  respond(
    {
      items: [session("s1", 1)],
      next_cursor: null,
      freshness: { read_at: "2026-01-01T10:00:00Z" },
    },
    {
      items: [
        {
          id: "a",
          status: "booked",
          patient: { mrn: "P-1", display_name: "Booked" },
        },
      ],
      next_cursor: null,
    },
    { items: [], next_cursor: null },
  );
  const operations = ops(),
    opened = vi.fn(),
    user = userEvent.setup();
  render(
    <SessionBoard
      scope="tab"
      services={[{ code: "outpatient", display_name: "Outpatient" }]}
      operations={operations}
      onOpen={opened}
    />,
  );
  expect(await screen.findByText(/2 of 3 places left/)).toBeInTheDocument();
  await user.click(
    screen.getByRole("button", { name: "Show booked patients" }),
  );
  await user.click(await screen.findByRole("button", { name: "Open record" }));
  expect(opened).toHaveBeenCalledWith({ mrn: "P-1", display_name: "Booked" });
  await user.click(screen.getByRole("button", { name: "Close session" }));
  expect(operations.execute).toHaveBeenCalledWith(
    "sessions/s1",
    { capacity: 3, status: "closed", note: "" },
    2,
    "PATCH",
  );
});

const visit = { id: "visit", version: 5, status: "active" } as Visit;
const result = {
  id: "result",
  order_id: "order",
  revision: 1,
  status: "final",
  values: [value],
  comment: "",
  critical: true,
  verifier_name: "Synthetic tech",
  self_verified: true,
  amendment_reason: "",
  verified_at: "2026-01-01T11:00:00Z",
} as LabResult;
function chart(extra: Partial<Chart>): Chart {
  return { orders: [order], specimens: [], results: [], ...extra } as Chart;
}

it("orders a test and requires the collector to confirm who the patient is", async () => {
  const operations = ops(),
    user = userEvent.setup();
  render(
    <OrdersPanel
      chart={chart({})}
      visit={visit}
      patient={patient}
      member={member("clinician", [
        "order.create",
        "specimen.collect",
        "order.cancel",
      ])}
      ownsVisit
      services={[{ code: "laboratory", display_name: "Laboratory" }]}
      operations={operations}
    />,
  );
  expect(screen.getByText(/Awaiting specimen/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Collect specimen" }));
  await user.click(
    screen.getByRole("button", { name: "Record specimen collected" }),
  );
  expect(operations.execute).not.toHaveBeenCalled();
  await user.type(
    screen.getByLabelText("Patient name as confirmed"),
    "Synthetic Patient",
  );
  await user.type(screen.getByLabelText("MRN as confirmed"), "P-1");
  await user.click(
    screen.getByRole("button", { name: "Record specimen collected" }),
  );
  expect(operations.execute).toHaveBeenLastCalledWith(
    "orders/order/specimens",
    expect.objectContaining({
      confirmed_mrn: "P-1",
      confirmed_name: "Synthetic Patient",
    }),
    1,
  );
  await user.type(screen.getByLabelText("Test"), "Malaria film");
  await user.type(screen.getByLabelText("Specimen"), "Capillary blood");
  await user.selectOptions(
    screen.getByLabelText("Laboratory service"),
    "laboratory",
  );
  await user.click(screen.getByRole("button", { name: "Place order" }));
  expect(operations.execute).toHaveBeenLastCalledWith(
    "visits/visit/orders",
    {
      test_name: "Malaria film",
      specimen_type: "Capillary blood",
      priority: "routine",
      performing_service: "laboratory",
      clinical_note: "",
    },
    5,
  );
});

it("shows a verified result with its provenance and closes the owner's review", async () => {
  const operations = ops(),
    user = userEvent.setup();
  const review = {
    id: "review",
    version: 3,
    order_id: "order",
    owner_id: "me",
    status: "open",
    critical: true,
  };
  const props = {
    visit,
    patient,
    ownsVisit: true,
    services: [],
    operations,
  };
  const { rerender } = render(
    <OrdersPanel
      {...props}
      chart={chart({
        orders: [{ ...order, status: "reported" }],
        results: [result],
        result_reviews: [review],
      } as Partial<Chart>)}
      member={member("clinician", ["result.acknowledge", "result.resolve"])}
    />,
  );
  expect(
    screen.getByText(/Critical result · Final report/),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/entered and verified by the same person/),
  ).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Acknowledge result" }));
  expect(operations.execute).toHaveBeenLastCalledWith(
    "result-reviews/review/acknowledge",
    {},
    3,
  );
  await user.selectOptions(screen.getByLabelText("Decision"), "no_action");
  await user.click(screen.getByRole("button", { name: "Close result review" }));
  expect(operations.execute).toHaveBeenCalledTimes(1);
  await user.type(
    screen.getByLabelText("Why no action is needed"),
    "Known and stable",
  );
  await user.click(screen.getByRole("button", { name: "Close result review" }));
  expect(operations.execute).toHaveBeenLastCalledWith(
    "result-reviews/review/resolve",
    { outcome: "no_action", evidence: "Known and stable" },
    3,
  );
  // A colleague who can read the chart sees the result but cannot answer for the owner.
  rerender(
    <OrdersPanel
      {...props}
      chart={chart({
        orders: [{ ...order, status: "reported", owner_id: "someone" }],
        results: [result],
        result_reviews: [{ ...review, owner_id: "someone" }],
      } as Partial<Chart>)}
      member={member("nurse", [])}
    />,
  );
  expect(screen.getByText("6.1 g/dL")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Acknowledge result" }),
  ).not.toBeInTheDocument();
});

it("receives a specimen by its label, enters values and verifies in the laboratory", async () => {
  const operations = ops(),
    user = userEvent.setup();
  const specimen = {
    id: "specimen",
    version: 1,
    order_id: "order",
    accession: "260101-ABCDEFG",
    status: "collected",
    rejected_reason: "",
  };
  const item = {
    order: { ...order, status: "collected" },
    patient: { ...patient, date_of_birth: "1990-01-01", sex: "female" },
    specimens: [specimen],
    reports: [],
  } as unknown as LabItem;
  const can = () => true;
  const { rerender } = render(
    <LabOrder item={item} can={can} operations={operations} />,
  );
  expect(
    screen.getByText(/Synthetic Patient · P-1 · born 1990-01-01/),
  ).toBeInTheDocument();
  await user.type(
    screen.getByLabelText("Accession number on the specimen label"),
    "260101-ABCDEFG",
  );
  await user.click(screen.getByRole("button", { name: "Receive specimen" }));
  expect(operations.execute).toHaveBeenLastCalledWith(
    "specimens/specimen/receive",
    { accession: "260101-ABCDEFG" },
    1,
  );
  rerender(
    <LabOrder
      item={
        {
          ...item,
          order: { ...order, status: "in_progress", version: 3 },
          specimens: [{ ...specimen, status: "received" }],
        } as unknown as LabItem
      }
      can={can}
      operations={operations}
    />,
  );
  await user.type(screen.getByLabelText("Test"), "Haemoglobin");
  await user.type(screen.getByLabelText("Value"), "6.1");
  // The assessment is never preselected for the professional.
  expect(screen.getByLabelText("Your assessment")).toHaveValue("");
  await user.selectOptions(
    screen.getByLabelText("Your assessment"),
    "critical",
  );
  await user.click(
    screen.getByRole("button", { name: "Save values for verification" }),
  );
  expect(operations.execute).toHaveBeenLastCalledWith(
    "orders/order/reports",
    {
      values: [{ ...value, unit: "", reference_range: "" }],
      comment: "",
      amendment_reason: "",
    },
    3,
  );
  rerender(
    <LabOrder
      item={
        {
          ...item,
          order: { ...order, status: "in_progress", version: 3 },
          specimens: [{ ...specimen, status: "received" }],
          reports: [{ id: "report", version: 2, values: [value], comment: "" }],
        } as unknown as LabItem
      }
      can={can}
      operations={operations}
    />,
  );
  await user.click(
    screen.getByRole("button", { name: "Verify and release report" }),
  );
  expect(operations.execute).toHaveBeenLastCalledWith(
    "laboratory/reports/report/verify",
    {},
    2,
  );
  // Values were entered, so the specimen can no longer be rejected from here.
  expect(
    screen.queryByRole("button", { name: "Reject specimen" }),
  ).not.toBeInTheDocument();
});

it("amends a released result only with a reason and releases it by verification", async () => {
  const operations = ops(),
    user = userEvent.setup();
  const item = {
    order: { ...order, status: "reported", version: 4 },
    patient,
    specimens: [],
    reports: [],
    result,
  } as unknown as LabItem;
  const { rerender } = render(
    <ReportedOrder item={item} can={() => true} operations={operations} />,
  );
  await user.click(screen.getByRole("button", { name: "Amend this result" }));
  // The released values are the starting point; the reason is mandatory.
  expect(screen.getByLabelText("Value")).toHaveValue("6.1");
  await user.clear(screen.getByLabelText("Value"));
  await user.type(screen.getByLabelText("Value"), "9.1");
  await user.click(
    screen.getByRole("button", { name: "Save values for verification" }),
  );
  expect(operations.execute).not.toHaveBeenCalled();
  await user.type(
    screen.getByLabelText("Reason for amendment"),
    "Transcription error",
  );
  await user.click(
    screen.getByRole("button", { name: "Save values for verification" }),
  );
  expect(operations.execute).toHaveBeenLastCalledWith(
    "orders/order/reports",
    {
      values: [{ ...value, value: "9.1" }],
      comment: "",
      amendment_reason: "Transcription error",
    },
    4,
  );
  rerender(
    <ReportedOrder
      item={
        {
          ...item,
          reports: [
            { id: "amendment", version: 1, values: [value], comment: "" },
          ],
        } as unknown as LabItem
      }
      can={() => true}
      operations={operations}
    />,
  );
  expect(
    screen.queryByRole("button", { name: "Amend this result" }),
  ).not.toBeInTheDocument();
  await user.click(
    screen.getByRole("button", { name: "Verify and release amendment" }),
  );
  expect(operations.execute).toHaveBeenLastCalledWith(
    "laboratory/reports/amendment/verify",
    {},
    1,
  );
});

it("shows a raised result escalation without values and lets a clinician take it over", async () => {
  const operations = ops(),
    user = userEvent.setup();
  const item = {
    id: "e1",
    version: 2,
    subject_kind: "result_unacknowledged",
    due_at: "2026-01-01T10:00:00Z",
    limit_minutes: null,
    acknowledged_at: null,
    level: 2,
    escalated_to_name: "Synthetic lead",
    patient: { id, mrn: "P-1" },
    visit: null,
    task: null,
    review: {
      id: "review",
      version: 4,
      critical: true,
      owner_name: "Synthetic owner",
      mine: false,
    },
  } as unknown as Escalation;
  const { rerender } = render(
    <ServiceInbox
      items={[item]}
      readAt={Date.parse("2026-01-01T10:30:00Z")}
      canAcknowledge={false}
      canTake
      operations={operations}
    />,
  );
  const article = screen.getByRole("article");
  expect(article).toHaveTextContent("Critical result not yet acknowledged");
  expect(article).toHaveTextContent("Raised to Synthetic lead");
  expect(article).toHaveTextContent(
    "Owner: Synthetic owner. The result is not shown here.",
  );
  await user.click(
    screen.getByRole("button", { name: "Take over this result review" }),
  );
  expect(operations.execute).toHaveBeenCalledWith(
    "result-reviews/review/take",
    {},
    4,
  );
  rerender(
    <ServiceInbox
      items={[{ ...item, escalated_to_name: null }]}
      readAt={0}
      canAcknowledge={false}
      operations={operations}
    />,
  );
  expect(screen.getByRole("article")).toHaveTextContent(
    "no service lead is available",
  );
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("sends a waiting patient to another service from the queue", async () => {
  const item = {
    visit: {
      id: "visit",
      version: 2,
      service: "outpatient",
      status: "registered",
      registered_at: new Date().toISOString(),
      acuity: "urgent",
      reason: "Tooth pain",
    },
    patient,
    triage: null,
  } as unknown as QueueItem;
  respond(
    { items: [item], next_cursor: null },
    { items: [], next_cursor: null },
  );
  const operations = ops(),
    user = userEvent.setup();
  render(
    <QueueBoard
      scope="tab"
      member={member("nurse", ["queue.read", "visit.route"])}
      operations={operations}
      onOpen={vi.fn()}
      services={[
        { code: "outpatient", display_name: "Outpatient" },
        { code: "dental", display_name: "Dental" },
      ]}
    />,
  );
  await user.click(
    await screen.findByRole("button", { name: "Send to another service" }),
  );
  const service = screen.getByLabelText("Service");
  expect(
    within(service).queryByRole("option", { name: "Outpatient" }),
  ).toBeNull();
  await user.selectOptions(service, "dental");
  await user.type(screen.getByLabelText("Reason"), "Dental pain only");
  await user.click(screen.getByRole("button", { name: "Send patient" }));
  expect(operations.execute).toHaveBeenCalledWith(
    "visits/visit/route",
    { to_service: "dental", reason: "Dental pain only", capacity_override: "" },
    2,
  );
});

it("marks a fact that was recorded on another record of the same person", () => {
  render(
    <FactEvidence
      fact={
        {
          origin_mrn: "D-9",
          status: "active",
          certainty: "unconfirmed",
          source: "patient",
          source_detail: "Interview",
          effective_at: "2026-01-01T10:00:00Z",
          recorded_at: "2026-01-01T10:00:00Z",
        } as ChartFact
      }
    />,
  );
  expect(screen.getByText(/Recorded on record D-9/)).toBeInTheDocument();
});

it("exposes exactly the new staff routes and none of the account holder's", () => {
  for (const [path, method] of [
    [["sessions"], "GET"],
    [["sessions"], "POST"],
    [["sessions", id], "PATCH"],
    [["sessions", id, "appointments"], "GET"],
    [["patients", id, "appointments"], "GET"],
    [["appointments"], "POST"],
    [["appointments", id, "check-in"], "POST"],
    [["appointments", id, "reschedule"], "POST"],
    [["visits", id, "route"], "POST"],
    [["visits", id, "orders"], "POST"],
    [["patients", id, "medapp-link"], "POST"],
    [["patient-links", id, "end"], "POST"],
    [["notifications"], "GET"],
    [["notifications", id, "read"], "POST"],
    [["laboratory", "worklist"], "GET"],
    [["laboratory", "reported"], "GET"],
    [["orders", id, "specimens"], "POST"],
    [["orders", id, "reports"], "POST"],
    [["specimens", id, "receive"], "POST"],
    [["laboratory", "reports", id], "PATCH"],
    [["laboratory", "reports", id, "verify"], "POST"],
    [["result-reviews"], "GET"],
    [["result-reviews", id, "resolve"], "POST"],
    [["result-reviews", id, "take"], "POST"],
  ] as [string[], string][])
    expect(permitted(path, method)).toBe(`/v1/facilityos/${path.join("/")}`);
  for (const [path, method] of [
    [["me", "links"], "GET"],
    [["me", "links", "confirm"], "POST"],
    [["me", "links", id, "revoke"], "POST"],
    [["appointments"], "GET"],
    [["laboratory", "results", id], "PATCH"],
    [["result-reviews", id, "reopen"], "POST"],
    [["notifications"], "POST"],
    [["orders", id], "GET"],
  ] as [string[], string][])
    expect(permitted(path, method)).toBeNull();
});

it("corrects registered details with a reason against the version read", async () => {
  const { IdentityPanel } = await import("@/features/frontdoor/identity-panel");
  const detail = {
    patient: {
      ...patient,
      version: 9,
      date_of_birth: "1990-01-01",
      sex: "female",
    },
    identifiers: [],
    links: [],
    reviews: [],
    changes: [
      {
        id: "c1",
        before: { display_name: "Sinthetic Patient", sex: "female" },
        after: { display_name: "Synthetic Patient", sex: "female" },
        reason: "Spelling on the ID card",
        changed_at: "2026-01-01T10:00:00Z",
      },
    ],
  };
  const corrected = {
    ...detail,
    patient: { ...detail.patient, version: 10, sex: "male" },
  };
  respond(detail, corrected);
  const operations = ops(),
    told = vi.fn(),
    user = userEvent.setup();
  render(
    <IdentityPanel
      patient={patient}
      scope="tab"
      operations={operations}
      onPatient={told}
    />,
  );
  // Earlier values stay visible with the reason they were changed.
  expect(
    await screen.findByText(
      /display name was “Sinthetic Patient”.*Spelling on the ID card/,
    ),
  ).toBeInTheDocument();
  await user.click(
    screen.getByRole("button", { name: "Correct name, date of birth or sex" }),
  );
  expect(screen.queryByLabelText(/MRN/)).not.toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText("Sex"), "male");
  await user.click(screen.getByRole("button", { name: "Save correction" }));
  expect(operations.execute).not.toHaveBeenCalled();
  await user.type(
    screen.getByLabelText("Reason for the correction"),
    "Entered wrongly",
  );
  await user.click(screen.getByRole("button", { name: "Save correction" }));
  expect(operations.execute).toHaveBeenCalledWith(
    `patients/${id}/demographics`,
    {
      display_name: "Synthetic Patient",
      date_of_birth: "1990-01-01",
      sex: "male",
      identity_certainty: "patient_reported",
      reason: "Entered wrongly",
    },
    9,
  );
  await waitFor(() => expect(told).toHaveBeenCalledWith(corrected.patient));
});
