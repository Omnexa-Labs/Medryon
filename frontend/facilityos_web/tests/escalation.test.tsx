import { afterEach, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ServiceInbox } from "@/features/care/service-inbox";
import { ConfigurationForms } from "@/features/administration/configuration";
import { PatientDetail } from "@/features/patients/patient-detail";
import { VisitFlow } from "@/features/patients/visit-flow";
import { loadWorkspace } from "@/features/workspace/data";
import type { Configuration, Staff } from "@/features/administration/types";
import type {
  Chart,
  Escalation,
  Identity,
  Membership,
  Patient,
  Visit,
} from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
import { permitted } from "@/server/policy";

const id = "44444444-4444-4444-8444-444444444444";
afterEach(() => vi.unstubAllGlobals());
function ops() {
  return {
    execute: vi.fn().mockResolvedValue({ resource: {} }),
    retry: vi.fn(),
    busy: false,
    uncertain: false,
    error: "",
  } as unknown as OperationRunner;
}
const now = Date.parse("2026-01-01T12:00:00Z");
const waiting = {
  id: "waiting",
  version: 1,
  subject_kind: "visit_waiting",
  due_at: "2026-01-01T10:30:00Z",
  limit_minutes: 30,
  status: "open",
  acknowledged_at: null,
  acknowledged_by_name: null,
  acknowledgement_note: "",
  patient: { id, mrn: "W-1", display_name: "Waiting Synthetic" },
  visit: {
    id: "visit",
    acuity: null,
    arrival_mode: "walk_in",
    registered_at: "",
  },
  task: null,
} as Escalation;
const overdue = {
  ...waiting,
  id: "task",
  version: 2,
  subject_kind: "task_overdue",
  limit_minutes: null,
  acknowledged_at: "2026-01-01T11:00:00Z",
  acknowledged_by_name: "Synthetic nurse",
  acknowledgement_note: "Phoned the owner",
  patient: { id, mrn: "T-1" },
  visit: null,
  task: {
    id: "t",
    due_at: "",
    owner_name: "Synthetic clinician",
    mine: false,
  },
} as Escalation;

it("shows overdue work with its owner and records one acknowledgement", async () => {
  const operations = ops(),
    user = userEvent.setup();
  render(
    <ServiceInbox
      items={[waiting, overdue]}
      readAt={now}
      canAcknowledge
      operations={operations}
    />,
  );
  const [first, second] = screen.getAllByRole("article");
  expect(first).toHaveTextContent("Waiting beyond 30 min: Waiting Synthetic");
  expect(first).toHaveTextContent("W-1 · overdue by 1 h 30 min · Not triaged");
  expect(first).toHaveTextContent("Not yet acknowledged");
  // An overdue follow-up names its owner, never the patient or the task content.
  expect(second).toHaveTextContent("Owner: Synthetic clinician");
  expect(second).toHaveTextContent("Acknowledged by Synthetic nurse");
  expect(second).toHaveTextContent("Phoned the owner");
  expect(within(second).queryByRole("button")).not.toBeInTheDocument();
  await user.click(within(first).getByRole("button", { name: "Acknowledge" }));
  await user.click(
    screen.getByRole("button", { name: "Record acknowledgement" }),
  );
  expect(operations.execute).not.toHaveBeenCalled();
  await user.type(
    screen.getByLabelText("What you are doing about it"),
    "Calling to triage",
  );
  await user.click(
    screen.getByRole("button", { name: "Record acknowledgement" }),
  );
  expect(operations.execute).toHaveBeenCalledWith(
    "escalations/waiting/acknowledge",
    { note: "Calling to triage" },
    1,
  );
});

it("warns when the escalation timers have stopped instead of saying nothing is overdue", () => {
  render(
    <ServiceInbox
      items={[]}
      readAt={now}
      canAcknowledge
      timersRunning={false}
      operations={ops()}
    />,
  );
  expect(screen.getByRole("alert")).toHaveTextContent(
    /escalation timers are not running/,
  );
  expect(screen.queryByText("Nothing is overdue.")).not.toBeInTheDocument();
});

it("offers no acknowledgement without the privilege and states an empty inbox", () => {
  const { rerender } = render(
    <ServiceInbox
      items={[waiting]}
      readAt={now}
      canAcknowledge={false}
      operations={ops()}
    />,
  );
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  rerender(
    <ServiceInbox items={[]} readAt={now} canAcknowledge operations={ops()} />,
  );
  expect(screen.getByText("Nothing is overdue.")).toBeInTheDocument();
});

it("saves only the waiting limits an administrator entered", async () => {
  const operations = ops(),
    user = userEvent.setup();
  const record = { id, version: 3, facility_id: id };
  const config = {
    facility: { ...record, type: "facility" },
    units: [{ ...record, type: "unit", display_name: "General", active: true }],
    services: [
      {
        ...record,
        type: "service",
        code: "outpatient",
        display_name: "Outpatient",
        unit_id: id,
        active: true,
        waiting_limits: { urgent: 60 },
      },
    ],
    role_actions: {},
  } as unknown as Configuration;
  const staff = [
    { id: "lead", role: "clinician", service: "outpatient", active: true },
    { id: "other", role: "clinician", service: "dental", active: true },
    { id: "nurse", role: "nurse", service: "outpatient", active: true },
  ].map((m) => ({ ...m, display_name: m.id, subject: m.id })) as Staff[];
  render(
    <ConfigurationForms data={config} operations={operations} staff={staff} />,
  );
  const form = screen
    .getByRole("button", { name: "Update service" })
    .closest("form")!;
  expect(within(form).getByLabelText("Urgent")).toHaveValue(60);
  await user.clear(within(form).getByLabelText("Urgent"));
  await user.type(within(form).getByLabelText("Not yet triaged"), "45");
  await user.type(within(form).getByLabelText("Most patients waiting"), "25");
  // Only clinicians of this service can be its lead.
  const lead = within(form).getByLabelText(
    "Service lead for unacknowledged escalations",
  );
  expect(
    within(lead)
      .getAllByRole("option")
      .map((o) => o.textContent),
  ).toEqual(["No service lead", "lead"]);
  await user.selectOptions(lead, "lead");
  await user.click(screen.getByRole("button", { name: "Update service" }));
  expect(operations.execute).toHaveBeenCalledWith(
    `administration/services/${id}`,
    {
      display_name: "Outpatient",
      unit_id: id,
      active: true,
      waiting_limits: { untriaged: 45 },
      queue_capacity: 25,
      clinician_capacity: null,
      escalation_lead_id: "lead",
      escalation_after_minutes: null,
      result_limit_minutes: null,
    },
    3,
    "PATCH",
  );
});

const identity = {
  scope: "tab",
  context: {
    membership: { role: "clinician", privileges: ["inbox.read"] },
  },
} as Identity;
function serve(chart: (url: string) => Response) {
  const fetch = vi.fn(async (url: string) =>
    url.includes("/chart")
      ? chart(url)
      : new Response(JSON.stringify({ items: [], next_cursor: null })),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
it("loads the chosen visit and the service inbox, using the chart's own visit page", async () => {
  const fetch = serve(
    () =>
      new Response(
        JSON.stringify({
          patient: { id: "p" },
          visit_id: "v2",
          visits: [{ id: "v2" }],
          visits_next_cursor: "cursor",
        }),
      ),
  );
  const result = await loadWorkspace(identity, "p", undefined, "v2");
  const urls = fetch.mock.calls.map((c) => c[0]);
  expect(urls).toContain("/api/facilityos/patients/p/chart?visit=v2");
  expect(urls).toContain("/api/facilityos/service-inbox");
  // No separate visit listing: a clinical role sees only what its chart authorized.
  expect(urls.some((u) => u.endsWith("/visits"))).toBe(false);
  expect(result.visits).toEqual({
    items: [{ id: "v2" }],
    next_cursor: "cursor",
  });
});
it("falls back to the patient's current visit when the chosen one left the care scope", async () => {
  const fetch = serve((url) =>
    url.includes("?visit=")
      ? new Response(
          JSON.stringify({ error: { code: "resource_unavailable" } }),
          {
            status: 404,
          },
        )
      : new Response(
          JSON.stringify({ patient: { id: "p" }, visit_id: "v1", visits: [] }),
        ),
  );
  const result = await loadWorkspace(identity, "p", undefined, "gone");
  expect(result.chart?.visit_id).toBe("v1");
  expect(fetch.mock.calls.filter((c) => c[0].includes("/chart"))).toHaveLength(
    2,
  );
});

it("reloads the chart for another visit and pages earlier visits and clinicians", async () => {
  const onVisit = vi.fn(),
    moreVisits = vi.fn(),
    moreRoster = vi.fn(),
    user = userEvent.setup();
  const visit = (key: string, day: string) =>
    ({
      id: key,
      version: 2,
      patient_id: id,
      status: "active",
      service: "outpatient",
      reason: `Reason ${key}`,
      registered_at: `2026-01-${day}T10:00:00Z`,
    }) as Visit;
  const visits = [visit("new", "09"), visit("old", "02")];
  const patient = {
    id,
    mrn: "H-1",
    display_name: "History",
    identity_certainty: "patient_reported",
  } as Patient;
  const chart = {
    patient,
    visits,
    visit_id: "old",
    scopes: [],
    encounters: [],
    observations: [],
    drafts: [],
    signed_notes: [],
    tasks: [],
    freshness: { chart_revision: 1, authority: "a", read_at: "" },
  } as unknown as Chart;
  const member = {
    id: "nurse",
    role: "nurse",
    service: "outpatient",
    version: 1,
    privileges: [],
  } as Membership;
  const { unmount } = render(
    <PatientDetail
      patient={patient}
      visits={visits}
      chart={chart}
      roster={[]}
      services={[]}
      member={member}
      operations={ops()}
      sessionScope="tab"
      onVisit={onVisit}
      onMoreVisits={moreVisits}
    />,
  );
  // The patient's identity stays in the pinned context of every record view.
  expect(
    screen.getByRole("banner", { name: "Patient context" }),
  ).toHaveTextContent(patient.display_name);
  // The server's selected visit is shown even though it is not the newest.
  const picker = screen.getByLabelText("Care visit");
  expect(picker).toHaveValue("old");
  await user.selectOptions(picker, "new");
  expect(onVisit).toHaveBeenCalledWith("new");
  await user.click(screen.getByRole("button", { name: "Load earlier visits" }));
  expect(moreVisits).toHaveBeenCalledOnce();
  unmount();
  // A work item that points at a section opens the record there, not on Overview.
  const pointed = render(
    <PatientDetail
      patient={patient}
      visits={visits}
      chart={chart}
      roster={[]}
      services={[]}
      member={member}
      operations={ops()}
      sessionScope="tab"
      initialTab="Orders and results"
    />,
  );
  expect(
    screen.getByRole("button", { name: "Orders and results" }),
  ).toHaveClass("active");
  expect(screen.queryByRole("heading", { name: "Current visit" })).toBeNull();
  pointed.unmount();
  render(
    <VisitFlow
      patient={patient}
      visits={[{ ...visits[0], status: "registered" }]}
      roster={[]}
      services={[]}
      operations={ops()}
      onMoreRoster={moreRoster}
    />,
  );
  await user.click(
    screen.getByRole("button", { name: "Load more clinicians" }),
  );
  expect(moreRoster).toHaveBeenCalledOnce();
});

it("exposes exactly the escalation routes through the BFF", () => {
  expect(permitted(["service-inbox"], "GET")).toBe(
    "/v1/facilityos/service-inbox",
  );
  expect(permitted(["administration", "escalations"], "GET")).not.toBeNull();
  expect(permitted(["escalations", id, "acknowledge"], "POST")).not.toBeNull();
  for (const [path, method] of [
    [["service-inbox"], "POST"],
    [["escalations", id], "GET"],
    [["escalations", id, "resolve"], "POST"],
    [["administration", "escalations"], "POST"],
  ] as [string[], string][])
    expect(permitted(path, method)).toBeNull();
});
