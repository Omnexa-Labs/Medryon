import { it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MembershipOnboarding } from "@/features/administration/onboarding";
import { StaffDetail, InviteForm } from "@/features/administration/workforce";
import { CoverageList } from "@/features/administration/coverage";
import { VisitFlow } from "@/features/patients/visit-flow";
import { permitted } from "@/server/policy";
import type { Configuration, Staff } from "@/features/administration/types";
import type { Identity, Patient } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
const id = "11111111-1111-4111-8111-111111111111";
const member: Staff = {
  id,
  version: 3,
  facility_id: id,
  type: "membership",
  subject: id,
  display_name: "Synthetic staff",
  role: "clinician",
  service: "outpatient",
  status: "active",
  active: true,
  on_duty: false,
  duty_until: null,
  privileges: [],
  credential_status: "approved",
  credential_actions: ["note.sign"],
  eligible_until: null,
  credential_reference: null,
  credential_sequence: 1,
  status_reason: "",
};
const config: Configuration = {
  facility: {
    id,
    version: 1,
    facility_id: id,
    type: "facility",
    display_name: "Synthetic",
    organization_name: "Training",
    country: "GH",
    timezone: "Africa/Accra",
    registration_reference: "SYNTHETIC",
  },
  units: [],
  services: [],
  role_actions: { clinician: ["note.sign", "patient.register"] },
  viewer: { ...member, subject: "different-admin", role: "administrator" },
};
function ops() {
  return {
    execute: vi.fn().mockResolvedValue({ resource: {} }),
    busy: false,
    uncertain: false,
    error: "",
    retry: vi.fn(),
  } as unknown as OperationRunner;
}
it("requires explicit invitation acceptance and preserves its version", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      new Response(
        JSON.stringify({ resource: { status: "active" }, state: "committed" }),
        { headers: { "Content-Type": "application/json" } },
      ),
    );
  const refresh = vi.fn().mockResolvedValue(undefined);
  const identity: Identity = {
    scope: "tab",
    demo: false,
    grants: [],
    context: {
      label: "Synthetic",
      membership: { ...member, status: "invited" },
    },
  };
  render(
    <MembershipOnboarding
      identity={identity}
      onRefresh={refresh}
      onLogout={vi.fn()}
    />,
  );
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Accept invitation" }));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  const init = fetch.mock.calls[0][1]!;
  expect(init.body).toBe(JSON.stringify({ accept: true }));
  expect(new Headers(init.headers).get("If-Match")).toBe("3");
  fetch.mockRestore();
});
it("shows independent credential review only to reviewers and disables self administration", () => {
  const operations = ops();
  const { rerender } = render(
    <StaffDetail
      member={member}
      reviews={[]}
      config={config}
      operations={operations}
    />,
  );
  expect(
    screen.queryByLabelText("Signed eligibility assertion"),
  ).not.toBeInTheDocument();
  expect(screen.getByLabelText("patient · register")).toBeDisabled();
  rerender(
    <StaffDetail
      member={member}
      reviews={[]}
      config={{
        ...config,
        viewer: { ...config.viewer, subject: member.subject },
      }}
      operations={operations}
    />,
  );
  expect(screen.getByRole("button", { name: "Change status" })).toBeDisabled();
  rerender(
    <StaffDetail
      member={member}
      reviews={[]}
      config={{
        ...config,
        viewer: { ...config.viewer, role: "credential_reviewer" },
      }}
      operations={operations}
    />,
  );
  expect(
    screen.getByLabelText("Signed eligibility assertion"),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Save privileges" }),
  ).not.toBeInTheDocument();
});
it("submits a reasoned suspension with the displayed membership version", () => {
  const operations = ops();
  render(
    <StaffDetail
      member={member}
      reviews={[]}
      config={config}
      operations={operations}
    />,
  );
  fireEvent.change(screen.getByLabelText("New status"), {
    target: { value: "suspended" },
  });
  fireEvent.change(screen.getAllByLabelText("Reason")[0], {
    target: { value: "Immediate restriction" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Change status" }));
  expect(operations.execute).toHaveBeenCalledWith(
    `administration/members/${id}/status`,
    { status: "suspended", reason: "Immediate restriction" },
    3,
  );
});
it("requires a clinical successor to explicitly accept coverage and disables unknown-outcome actions", () => {
  const operations = ops(),
    item = {
      id,
      version: 4,
      facility_id: id,
      type: "coverage_case",
      membership_id: id,
      service: "outpatient",
      reason: "Coverage required",
      status: "awaiting_acceptance",
      scope_count: 2,
      task_count: 1,
    };
  const { rerender } = render(
    <CoverageList items={[item]} canAccept={false} operations={operations} />,
  );
  expect(
    screen.queryByRole("button", { name: "Accept coverage" }),
  ).not.toBeInTheDocument();
  rerender(
    <CoverageList
      items={[item]}
      canAccept
      operations={{ ...operations, uncertain: true }}
    />,
  );
  expect(
    screen.getByRole("button", { name: "Accept coverage" }),
  ).toBeDisabled();
  rerender(<CoverageList items={[item]} canAccept operations={operations} />);
  fireEvent.click(screen.getByRole("button", { name: "Accept coverage" }));
  expect(operations.execute).toHaveBeenCalledWith(
    `coverage/${id}/accept`,
    {},
    4,
  );
});
it("keeps invitation creation separate from clinical privilege assignment", () => {
  render(<InviteForm config={config} operations={ops()} />);
  expect(screen.getByLabelText("Platform account ID")).toBeRequired();
  expect(screen.queryByLabelText(/privilege/i)).not.toBeInTheDocument();
});
it("registers a visit in the configured selected service", () => {
  const operations = ops(),
    patient = { id } as Patient;
  render(
    <VisitFlow
      patient={patient}
      visits={[]}
      roster={[]}
      services={[
        { code: "outpatient", display_name: "Outpatient" },
        { code: "review", display_name: "Review clinic" },
      ]}
      operations={operations}
    />,
  );
  fireEvent.change(screen.getByLabelText("Service"), {
    target: { value: "review" },
  });
  fireEvent.change(screen.getByLabelText("Reason for visit"), {
    target: { value: "Review" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Register new visit" }));
  expect(operations.execute).toHaveBeenCalledWith("visits", {
    patient_id: id,
    service: "review",
    reason: "Review",
    arrival_mode: "walk_in",
  });
});
it("limits the BFF to declared administration routes", () => {
  expect(permitted(["administration", "members", id, "reviews"], "POST")).toBe(
    `/v1/facilityos/administration/members/${id}/reviews`,
  );
  expect(permitted(["members", id, "respond"], "POST")).toBe(
    `/v1/facilityos/members/${id}/respond`,
  );
  expect(permitted(["administration", "sql"], "POST")).toBeNull();
  expect(permitted(["administration", "members", id], "DELETE")).toBeNull();
  expect(
    permitted(["administration", "members", id, "reviews"], "GET"),
  ).toBeNull();
});
