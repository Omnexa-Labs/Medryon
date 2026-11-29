import { afterEach, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PrescriptionsPanel } from "@/features/prescribing/prescriptions-panel";
import { SafetyPanel } from "@/features/prescribing/safety-panel";
import type {
  IssuedPrescription,
  Prescription,
  PrescriptionIntent,
  SafetyReview,
} from "@/features/prescribing/types";
import type { Chart, Membership, Patient, Visit } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
import { permitted } from "@/server/policy";

const id = "66666666-6666-4666-8666-666666666666";
afterEach(() => vi.restoreAllMocks());
const visit = { id: "visit", version: 4, status: "active" } as Visit;
const patient = {
  id,
  mrn: "RX-1",
  display_name: "Synthetic Patient",
} as Patient;
const clinician: Membership = {
  id: "me",
  role: "clinician",
  service: "outpatient",
  version: 1,
  privileges: [
    "prescription.draft",
    "prescription.update",
    "prescription.freeze",
    "prescription.issue",
    "prescription.cancel",
  ],
};
const line = {
  medication: "Penicillin V",
  form: "tablet",
  strength: "250 mg",
  dose: "1 tablet",
  route: "oral",
  frequency: "four times daily",
  duration: "5 days",
  quantity: "20",
  indication: "Synthetic indication",
  instructions: "",
};
const safety: SafetyReview = {
  allergies: [
    {
      id: "a",
      label: "Penicillin",
      reaction: "Rash",
      severity: "moderate",
      certainty: "confirmed",
    },
  ],
  allergy_review: "not_reviewed",
  medications: [],
  name_matches: [
    { item: 0, medication: "Penicillin V", allergy: "Penicillin" },
  ],
  checks: {},
};
const draft = {
  id: "draft",
  version: 2,
  visit_id: "visit",
  prescriber_id: "me",
  items: [line],
  valid_until: "2027-01-01",
  repeats_allowed: 1,
  note: "",
  replaces_id: null,
  status: "draft",
  ended_reason: "",
} as Prescription;
const intent = {
  id: "intent",
  version: 1,
  prescription_id: "draft",
  challenge: "challenge",
  expires_at: "2026-01-01T10:05:00Z",
  safety,
} as PrescriptionIntent;
const chart = (extra: Partial<Chart>) =>
  ({ prescriptions: [], issued_prescriptions: [], ...extra }) as Chart;
function panel(operations: OperationRunner, data: Chart, member = clinician) {
  return (
    <PrescriptionsPanel
      chart={data}
      visit={visit}
      patient={patient}
      member={member}
      ownsVisit
      operations={operations}
    />
  );
}

it("states what was not checked and never calls an empty allergy list safe", () => {
  render(
    <SafetyPanel
      safety={{
        ...safety,
        allergies: [],
        name_matches: [],
        allergy_review: "none_reported",
      }}
    />,
  );
  expect(
    screen.getByText(/This is not a statement that the patient has none/),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      /Interactions, duplicate therapy and dose range are not checked/,
    ),
  ).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("saves the draft, freezes it and issues only after both confirmations and a reason", async () => {
  const execute = vi
    .fn()
    .mockResolvedValueOnce({ resource: draft })
    .mockResolvedValueOnce({ resource: intent })
    .mockResolvedValue({ resource: {} });
  const operations = {
    execute,
    retry: vi.fn(),
    busy: false,
    uncertain: false,
    error: "",
  } as unknown as OperationRunner;
  const user = userEvent.setup({ delay: null });
  const { rerender } = render(panel(operations, chart({})));
  await user.click(screen.getByRole("button", { name: "New prescription" }));
  for (const [label, text] of [
    ["Medicine", line.medication],
    ["Form", line.form],
    ["Strength", line.strength],
    ["Dose", line.dose],
    ["Route", line.route],
    ["Frequency", line.frequency],
    ["Duration", line.duration],
    ["Quantity to supply", line.quantity],
    ["Indication", line.indication],
  ]) {
    // One input event per field: per-keystroke typing of ~120 characters re-rendered
    // the form each time and ran within 2% of the 5 s default timeout even on an idle
    // machine. When it timed out, its remaining steps typed into the next test's form
    // (the wrong withdrawal "reason" seen on 29 Nov). See testTimeout in vitest.config.ts.
    await user.click(screen.getByLabelText(label));
    await user.paste(text);
  }
  await user.type(screen.getByLabelText("Valid until"), "2027-01-01");
  await user.clear(screen.getByLabelText("Repeats allowed"));
  await user.type(screen.getByLabelText("Repeats allowed"), "1");
  await user.click(
    screen.getByRole("button", { name: "Save and review before issuing" }),
  );
  expect(execute).toHaveBeenNthCalledWith(
    1,
    "visits/visit/prescriptions",
    {
      items: [line],
      valid_until: "2027-01-01",
      repeats_allowed: 1,
      note: "",
      replaces_id: null,
    },
    4,
  );
  // The review freezes the version that was just saved.
  expect(execute).toHaveBeenNthCalledWith(
    2,
    "prescriptions/draft/issue-intents",
    {},
    2,
  );
  rerender(panel(operations, chart({ prescriptions: [draft] })));
  const review = screen.getByRole("region", { name: "Safety information" });
  expect(within(review).getByRole("alert")).toHaveTextContent(
    /same name as the recorded allergy “Penicillin”/,
  );
  const issue = screen.getByRole("button", { name: "Issue prescription" });
  expect(issue).toBeDisabled();
  await user.click(screen.getByLabelText(/I have read the recorded allergies/));
  await user.click(screen.getByLabelText(/I confirm this prescription/));
  await user.click(issue);
  // A medicine named like a recorded allergy cannot be issued without a reason.
  expect(execute).toHaveBeenCalledTimes(2);
  await user.type(
    screen.getByLabelText(
      "Reason for prescribing despite the recorded allergy",
    ),
    "Tolerated before",
  );
  await user.click(issue);
  expect(execute).toHaveBeenLastCalledWith(
    "prescription-intents/intent/issue",
    {
      challenge: "challenge",
      professional_confirmation: true,
      safety_acknowledged: true,
      override_reason: "Tolerated before",
    },
    1,
  );
  // A changed draft version makes the held review unusable.
  rerender(
    panel(operations, chart({ prescriptions: [{ ...draft, version: 3 }] })),
  );
  expect(
    screen.queryByRole("button", { name: "Issue prescription" }),
  ).not.toBeInTheDocument();
});

it("shows an issued prescription with its attestation and withdraws it with a reason", async () => {
  const operations = {
    execute: vi.fn().mockResolvedValue({ resource: {} }),
    retry: vi.fn(),
    busy: false,
    uncertain: false,
    error: "",
  } as unknown as OperationRunner;
  const user = userEvent.setup({ delay: null });
  const issued = {
    id: "issued",
    visit_id: "visit",
    prescription_id: "draft",
    prescriber_name: "Synthetic clinician",
    items: [line],
    valid_until: "2027-01-01",
    repeats_allowed: 1,
    note: "",
    safety,
    safety_override_reason: "Tolerated before",
    signing_scheme: "synthetic_test_attestation",
    payload_hash: "abcdef0123456789",
    replaces_id: null,
    issued_at: "2026-01-01T10:00:00Z",
  } as IssuedPrescription;
  const data = chart({
    prescriptions: [{ ...draft, status: "issued", version: 3 }],
    issued_prescriptions: [issued],
  });
  const { rerender } = render(panel(operations, data));
  const article = screen.getByRole("article");
  expect(article).toHaveTextContent("Penicillin V 250 mg tablet");
  expect(article).toHaveTextContent("not a personal legal signature");
  expect(article).toHaveTextContent("Reason: Tolerated before");
  await user.click(screen.getByRole("button", { name: "Withdraw" }));
  await user.type(screen.getByLabelText("Reason for withdrawing"), "Reaction");
  await user.click(screen.getByRole("button", { name: "Confirm withdrawal" }));
  expect(operations.execute).toHaveBeenCalledWith(
    "prescriptions/draft/cancel",
    { reason: "Reaction" },
    3,
  );
  // A nurse sees what was issued and can neither write nor withdraw.
  rerender(
    panel(operations, data, { ...clinician, role: "nurse", privileges: [] }),
  );
  expect(screen.getByRole("article")).toBeInTheDocument();
  for (const name of ["Withdraw", "Replace", "New prescription"])
    expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
  rerender(
    panel(
      operations,
      chart({
        prescriptions: [
          { ...draft, status: "cancelled", ended_reason: "Reaction" },
        ],
        issued_prescriptions: [issued],
      }),
    ),
  );
  expect(screen.getByRole("article")).toHaveTextContent("cancelled: Reaction");
  expect(
    screen.queryByRole("button", { name: "Print" }),
  ).not.toBeInTheDocument();
});

it("exposes exactly the prescribing routes through the BFF", () => {
  for (const [path, method] of [
    [["visits", id, "prescriptions"], "POST"],
    [["prescriptions", id], "PATCH"],
    [["prescriptions", id, "issue-intents"], "POST"],
    [["prescription-intents", id, "issue"], "POST"],
    [["prescriptions", id, "cancel"], "POST"],
  ] as [string[], string][])
    expect(permitted(path, method)).toBe(`/v1/facilityos/${path.join("/")}`);
  for (const [path, method] of [
    [["prescriptions", id], "GET"],
    [["prescriptions", id, "dispense"], "POST"],
    [["prescription-intents", id], "PATCH"],
  ] as [string[], string][])
    expect(permitted(path, method)).toBeNull();
});
