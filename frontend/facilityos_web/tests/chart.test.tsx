import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { FactForm } from "@/features/chart/fact-form";
import { FactHistory } from "@/features/chart/fact-history";
import {
  AllergySummary,
  StructuredChart,
} from "@/features/chart/structured-chart";
import { SectionReview } from "@/features/chart/section-review";
import type {
  ChartFact,
  ChartSection,
  StructuredChart as Data,
} from "@/features/chart/types";
import type { Membership, Visit, Encounter } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
import { permitted } from "@/server/policy";
const visit = {
  id: "visit",
  version: 2,
  status: "active",
  service: "outpatient",
} as Visit;
const member: Membership = {
  id: "clinician",
  role: "clinician",
  service: "outpatient",
  version: 1,
  privileges: [
    "allergy.record",
    "medication.record",
    "history.record",
    "condition.record",
    "chart.review",
  ],
};
const encounter = {
  id: "encounter",
  author_id: member.id,
  status: "in_progress",
} as Encounter;
const fact = {
  id: "fact",
  root_id: "fact",
  revision: 1,
  label: "Synthetic substance",
  status: "active",
  certainty: "unconfirmed",
  source: "patient",
  source_detail: "Patient interview",
  effective_at: "2026-01-01T12:00:01Z",
  recorded_at: "2026-01-02T12:00:00Z",
  performer_id: member.id,
  performer_name: "Synthetic clinician",
  performer_role: "clinician",
  amends_id: null,
  correction_reason: "",
  code: null,
  code_system: null,
  code_version: null,
  reaction: "Synthetic rash",
  severity: "unknown",
} as ChartFact;
const empty: ChartSection = {
  items: [],
  reviews: [],
  facts_hash: "a".repeat(64),
};
const populated: ChartSection = {
  ...empty,
  items: [fact],
  facts_hash: "b".repeat(64),
};
function ops() {
  return {
    execute: vi.fn().mockResolvedValue({ resource: {} }),
    retry: vi.fn(),
    busy: false,
    uncertain: false,
    error: "",
  } as unknown as OperationRunner;
}
function data(allergy = populated): Data {
  return { allergy, medication: empty, history: empty, condition: empty };
}
it("never interprets empty allergies as none known and flags stale negatives", () => {
  const { rerender } = render(
    <AllergySummary data={data(empty)} visit={visit} />,
  );
  expect(
    screen.getByText(/status requires an explicit review/),
  ).toBeInTheDocument();
  const reviewed = {
    ...empty,
    reviews: [
      {
        visit_id: visit.id,
        decision: "none_reported",
        stale: false,
        facts_hash: empty.facts_hash,
      },
    ],
  } as ChartSection;
  rerender(<AllergySummary data={data(reviewed)} visit={visit} />);
  expect(
    screen.getByText(/No current allergies reported at this visit/),
  ).toBeInTheDocument();
  rerender(
    <AllergySummary
      data={data({ ...populated, reviews: reviewed.reviews })}
      visit={visit}
    />,
  );
  expect(screen.getByText(/Synthetic substance/)).toBeInTheDocument();
  expect(screen.getByText(/review is out of date/)).toBeInTheDocument();
  expect(
    screen.queryByText(/No current allergies reported at this visit/),
  ).not.toBeInTheDocument();
});
it("records a sourced medication statement with explicit unknowns", async () => {
  const operations = ops(),
    done = vi.fn(),
    user = userEvent.setup();
  render(
    <FactForm
      section="medication"
      visit={visit}
      member={member}
      operations={operations}
      onDone={done}
    />,
  );
  await user.type(screen.getByLabelText("Medication name"), "Synthetic tablet");
  await user.type(screen.getByLabelText("Source details"), "Patient interview");
  await user.click(screen.getByRole("button", { name: "Save chart entry" }));
  expect(operations.execute).toHaveBeenCalledWith(
    "visits/visit/medications",
    expect.objectContaining({
      label: "Synthetic tablet",
      dose: "Unknown",
      route: "Unknown",
      frequency: "Unknown",
      status: "unknown",
      certainty: "unconfirmed",
      source: "patient",
      source_detail: "Patient interview",
      amends_id: null,
    }),
    2,
  );
  expect(done).toHaveBeenCalledOnce();
  expect(
    screen.getByText(/does not issue or change a prescription/),
  ).toBeInTheDocument();
});
it("links a diagnosis to the selected owned encounter", async () => {
  const operations = ops(),
    user = userEvent.setup();
  render(
    <FactForm
      section="condition"
      visit={visit}
      encounter={encounter}
      member={member}
      operations={operations}
      onDone={vi.fn()}
    />,
  );
  await user.type(screen.getByLabelText("Description"), "Synthetic diagnosis");
  await user.selectOptions(
    screen.getByLabelText("Entry type"),
    "encounter_diagnosis",
  );
  await user.type(
    screen.getByLabelText("Source details"),
    "Clinical assessment",
  );
  await user.click(screen.getByRole("button", { name: "Save chart entry" }));
  expect(operations.execute).toHaveBeenCalledWith(
    "visits/visit/conditions",
    expect.objectContaining({
      classification: "encounter_diagnosis",
      encounter_id: encounter.id,
    }),
    2,
  );
});
it("error markers preserve original content and require a reason", async () => {
  const operations = ops(),
    user = userEvent.setup();
  render(
    <FactForm
      section="allergy"
      previous={fact}
      visit={visit}
      member={member}
      operations={operations}
      onDone={vi.fn()}
    />,
  );
  await user.selectOptions(screen.getByLabelText("Status"), "entered_in_error");
  await user.click(screen.getByRole("button", { name: "Save chart entry" }));
  expect(operations.execute).not.toHaveBeenCalled();
  await user.type(
    screen.getByLabelText("Correction reason"),
    "Incorrect entry",
  );
  expect(screen.getByLabelText("Substance")).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Save chart entry" }));
  expect(operations.execute).toHaveBeenCalledWith(
    "visits/visit/allergies",
    expect.objectContaining({
      label: fact.label,
      effective_at: fact.effective_at,
      source_detail: fact.source_detail,
      reaction: fact.reaction,
      status: "entered_in_error",
      correction_reason: "Incorrect entry",
      amends_id: fact.id,
    }),
    2,
  );
});
it("keeps conflicting statements visible and limits nursing to reports", async () => {
  const nurse = {
    ...member,
    role: "nurse",
    privileges: member.privileges.filter((p) => p !== "condition.record"),
  };
  const operations = ops(),
    user = userEvent.setup();
  render(
    <StructuredChart
      data={data({
        ...populated,
        items: [
          { ...fact, certainty: "confirmed" },
          {
            ...fact,
            id: "report",
            performer_role: "nurse",
            certainty: "unconfirmed",
          },
        ],
      })}
      visit={visit}
      member={nurse}
      ownsVisit={false}
      operations={operations}
      scope="session"
    />,
  );
  const allergies = within(screen.getByRole("region", { name: "Allergies" }));
  expect(
    allergies.getAllByRole("heading", { name: "Synthetic substance" }),
  ).toHaveLength(2);
  expect(
    allergies.getAllByRole("button", { name: "Correct entry" }),
  ).toHaveLength(1);
  expect(
    within(
      screen.getByRole("region", { name: "Problems and diagnoses" }),
    ).queryByRole("button", { name: "Add entry" }),
  ).not.toBeInTheDocument();
  await user.click(allergies.getByRole("button", { name: "Add entry" }));
  const form = within(screen.getByRole("form", { name: "New chart entry" }));
  expect(
    form.queryByRole("option", { name: "confirmed" }),
  ).not.toBeInTheDocument();
  expect(
    form.queryByRole("option", { name: "clinician" }),
  ).not.toBeInTheDocument();
});
it("review uses the displayed hash and blocks negatives over current facts", async () => {
  const operations = ops(),
    user = userEvent.setup();
  render(
    <SectionReview
      data={populated}
      section="allergy"
      visit={visit}
      member={member}
      operations={operations}
      canWrite
    />,
  );
  expect(
    screen.getByRole("option", { name: "No current items reported" }),
  ).toBeDisabled();
  await user.selectOptions(
    screen.getByLabelText("Review decision"),
    "reviewed",
  );
  await user.type(
    screen.getByLabelText("Review details"),
    "Reviewed source with patient",
  );
  await user.click(
    screen.getByRole("button", { name: "Record section review" }),
  );
  expect(operations.execute).toHaveBeenCalledWith(
    "visits/visit/chart-reviews",
    {
      section: "allergy",
      facts_hash: populated.facts_hash,
      decision: "reviewed",
      source: "patient",
      source_detail: "Reviewed source with patient",
    },
    2,
  );
});
it("changed facts reset a pending review and lost scope removes writes", async () => {
  const operations = ops(),
    user = userEvent.setup();
  const props = {
    visit,
    member,
    ownsVisit: true,
    operations,
    scope: "session",
  };
  const { rerender } = render(<StructuredChart {...props} data={data()} />);
  const allergies = within(screen.getByRole("region", { name: "Allergies" }));
  await user.selectOptions(
    allergies.getByLabelText("Review decision"),
    "reviewed",
  );
  await user.type(allergies.getByLabelText("Review details"), "Old review");
  rerender(
    <StructuredChart
      {...props}
      data={data({ ...populated, facts_hash: "c".repeat(64) })}
    />,
  );
  expect(allergies.getByLabelText("Review decision")).toHaveValue("");
  expect(allergies.getByLabelText("Review details")).toHaveValue("");
  rerender(<StructuredChart {...props} ownsVisit={false} data={data()} />);
  expect(
    screen.queryByRole("button", { name: "Add entry" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Record section review" }),
  ).not.toBeInTheDocument();
});
it("uncertain outcomes block new writes and preserve input", () => {
  const operations = { ...ops(), uncertain: true };
  render(
    <FactForm
      section="allergy"
      previous={fact}
      visit={visit}
      member={member}
      operations={operations}
      onDone={vi.fn()}
    />,
  );
  expect(screen.getByLabelText("Substance")).toHaveValue(fact.label);
  expect(
    screen.getByRole("button", { name: "Save chart entry" }),
  ).toBeDisabled();
  expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
});
it("paginates history and clears it on authorization failure", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ items: [fact], next_cursor: "1" })),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error: { code: "resource_unavailable" } }),
        { status: 404 },
      ),
    );
  render(<FactHistory fact={fact} section="allergy" scope="session" />);
  await screen.findByText("Revision 1 · Synthetic substance");
  fireEvent.click(screen.getByRole("button", { name: "More revisions" }));
  await waitFor(() =>
    expect(screen.getByRole("alert")).toHaveTextContent(
      "not available in your current care scope",
    ),
  );
  expect(
    screen.queryByText("Revision 1 · Synthetic substance"),
  ).not.toBeInTheDocument();
  expect(fetch.mock.calls[1][0]).toContain("history?after=1");
  expect(fetch.mock.calls[0][1]?.headers).toEqual({
    "X-Session-Scope": "session",
  });
});
it("only exposes exact chart routes through the BFF", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  for (const action of [
    "allergies",
    "medications",
    "history",
    "conditions",
    "chart-reviews",
  ])
    expect(permitted(["visits", id, action], "POST")).toBeTruthy();
  expect(
    permitted(["chart-facts", "allergy", id, "history"], "GET"),
  ).toBeTruthy();
  expect(permitted(["chart-facts", "allergy", id], "DELETE")).toBeNull();
  expect(
    permitted(["chart-facts", "credential_review", id, "history"], "GET"),
  ).toBeNull();
  expect(permitted(["visits", id, "medications"], "PATCH")).toBeNull();
});
