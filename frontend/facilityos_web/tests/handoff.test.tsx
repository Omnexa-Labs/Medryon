import { expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { HandoffInbox } from "@/features/care/handoff-inbox";
import { HandoffForm } from "@/features/care/handoff";
import { PatientDetail } from "@/features/patients/patient-detail";
import type {
  Chart,
  Patient,
  Visit,
  Membership,
  Handoff,
  Scope,
  Workforce,
} from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
const handoff = {
  id: "offer",
  version: 3,
  patient_id: "patient",
  visit_id: "visit",
  source_service: "medicine",
  target_service: "surgery",
  summary: "Pending result review",
  sender_id: "sender",
  receiver_id: "receiver",
  patient: { display_name: "Synthetic Patient", mrn: "SYN-01" },
  status: "offered",
  decision_reason: "",
} as Handoff;
const operations = () =>
  ({
    execute: vi.fn().mockResolvedValue({}),
    busy: false,
    uncertain: false,
    retry: vi.fn(),
    error: "",
  }) as unknown as OperationRunner;
it("requires review before accepting the exact offered version", () => {
  const ops = operations();
  render(
    <HandoffInbox
      incoming={[handoff]}
      outgoing={[]}
      canDecline
      operations={ops}
    />,
  );
  expect(
    screen.getByRole("button", { name: "Accept responsibility" }),
  ).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(
    screen.getByRole("button", { name: "Accept responsibility" }),
  );
  expect(ops.execute).toHaveBeenCalledWith("handoffs/offer/accept", {}, 3);
});
it("refusal sends its reason and never invokes acceptance", () => {
  const ops = operations();
  render(
    <HandoffInbox
      incoming={[handoff]}
      outgoing={[]}
      canDecline
      operations={ops}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Decline with reason" }));
  fireEvent.change(screen.getByLabelText("Reason for declining"), {
    target: { value: "No suitable capacity" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Record refusal" }));
  expect(ops.execute).toHaveBeenCalledWith(
    "handoffs/offer/decline",
    { reason: "No suitable capacity" },
    3,
  );
  expect(ops.execute).toHaveBeenCalledTimes(1);
});
it("uncertain operations prevent a second decision", () => {
  const ops = { ...operations(), uncertain: true };
  render(
    <HandoffInbox
      incoming={[handoff]}
      outgoing={[]}
      canDecline
      operations={ops}
    />,
  );
  expect(screen.getByRole("checkbox")).toBeDisabled();
  expect(
    screen.getByRole("button", { name: "Decline with reason" }),
  ).toBeDisabled();
});
it("the sender sees refusal and retained responsibility", () => {
  render(
    <HandoffInbox
      incoming={[]}
      outgoing={[
        { ...handoff, status: "declined", decision_reason: "No capacity" },
      ]}
      canDecline={false}
      operations={operations()}
    />,
  );
  expect(screen.getByText("Receiver’s reason: No capacity")).toBeVisible();
  expect(screen.getByText(/You retain responsibility/)).toBeVisible();
});
it("offers only qualified recipients and shows their service", () => {
  const roster = [
    {
      id: "receiver",
      role: "clinician",
      service: "surgery",
      display_name: "Surgical clinician",
      privileges: ["handoff.accept", "encounter.start"],
    },
    {
      id: "wrong",
      role: "clinician",
      service: "medicine",
      display_name: "No acceptance authority",
      privileges: ["encounter.start"],
    },
  ] as Workforce[];
  render(
    <HandoffForm
      scope={
        {
          id: "scope",
          version: 2,
          holder_id: "sender",
          service: "medicine",
        } as Scope
      }
      roster={roster}
      operations={operations()}
    />,
  );
  expect(
    screen.getByRole("option", { name: "Surgical clinician · surgery" }),
  ).toBeVisible();
  expect(
    screen.queryByRole("option", { name: "No acceptance authority" }),
  ).not.toBeInTheDocument();
});

it("the transferred patient's documentation displays the sender's signed history read-only", () => {
  const patient = {
    id: "patient",
    display_name: "Synthetic patient",
    mrn: "SYN-TRANSFER",
    identity_certainty: "patient_reported",
  } as Patient;
  const visit = {
    id: "visit",
    status: "active",
    service: "surgery",
    registered_at: "2026-12-09T00:00:00Z",
  } as Visit;
  const chart = {
    patient,
    visit_id: visit.id,
    visits: [visit],
    scopes: [
      {
        id: "scope",
        visit_id: visit.id,
        holder_id: "receiver",
        ended_at: null,
      },
    ],
    encounters: [
      {
        id: "encounter",
        visit_id: visit.id,
        author_id: "sender",
        status: "signed",
        started_at: "2026-12-09T00:00:00Z",
      },
    ],
    signed_notes: [
      {
        id: "signed",
        encounter_id: "encounter",
        author_id: "sender",
        content: "Retained original signed note",
        signed_at: "2026-12-09T00:00:00Z",
        amends_id: null,
      },
    ],
    drafts: [],
    observations: [],
    tasks: [],
    freshness: { chart_revision: 2 },
  } as unknown as Chart;
  render(
    <PatientDetail
      patient={patient}
      visits={[visit]}
      chart={chart}
      services={[]}
      roster={[
        { id: "sender", display_name: "Original clinician" } as Workforce,
      ]}
      member={
        {
          id: "receiver",
          role: "clinician",
          service: "surgery",
          privileges: [],
          version: 1,
        } as Membership
      }
      operations={operations()}
      sessionScope="synthetic"
      initialTab="Documentation"
    />,
  );
  expect(screen.getByText("Retained original signed note")).toBeVisible();
  expect(
    screen.getByText(/Signed history from Original clinician/),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Create amendment" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Review and sign" }),
  ).not.toBeInTheDocument();
});
