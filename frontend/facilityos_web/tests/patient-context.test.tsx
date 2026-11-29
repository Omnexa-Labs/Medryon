import { expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { PatientContext } from "@/features/patients/patient-context";
import type { ChartFact, StructuredChart } from "@/features/chart/types";
import type { Patient, Visit } from "@/lib/types";

const patient = {
  id: "p",
  version: 1,
  mrn: "CTX-1",
  display_name: "Synthetic Patient",
  identity_certainty: "patient_reported",
  date_of_birth: "1990-01-01",
  chart_revision: 1,
  sex: "female",
} as Patient;
const visit = {
  id: "visit",
  version: 2,
  status: "active",
  acuity: "urgent",
} as Visit;
const fact = (label: string, extra: Partial<ChartFact> = {}) =>
  ({
    id: label,
    label,
    status: "active",
    certainty: "unconfirmed",
    reaction: "Synthetic reaction",
    ...extra,
  }) as ChartFact;
const chart = (items: ChartFact[], reviews: unknown[] = []) =>
  ({
    allergy: { items, facts_hash: "h1", reviews },
  }) as unknown as StructuredChart;

it("keeps identity, acuity and the recorded allergies with their certainty together", () => {
  render(
    <PatientContext
      patient={patient}
      visit={visit}
      structured={chart([
        fact("Penicillin", { certainty: "confirmed" }),
        fact("Latex"),
        fact("Refuted entry", { certainty: "refuted" }),
      ])}
      chartLoaded
      action={<button>New encounter</button>}
    />,
  );
  const bar = screen.getByRole("banner", { name: "Patient context" });
  expect(bar).toHaveTextContent("Synthetic Patient");
  expect(bar).toHaveTextContent(
    "CTX-1 · Patient-reported identity · born 1990-01-01 · female",
  );
  expect(bar).toHaveTextContent(
    "Allergies: Penicillin (confirmed); Latex (unconfirmed). Not reviewed for this visit or review is out of date.",
  );
  expect(bar).not.toHaveTextContent("Refuted entry");
  // Urgency is written out, never colour alone.
  expect(bar).toHaveTextContent("Urgent");
  expect(screen.getByRole("button", { name: "New encounter" })).toBeEnabled();
});

it("never shortens the allergy list silently", () => {
  render(
    <PatientContext
      patient={patient}
      visit={visit}
      structured={chart(["A", "B", "C", "D", "E"].map((l) => fact(l)))}
      chartLoaded
    />,
  );
  expect(screen.getByRole("banner")).toHaveTextContent(
    "C (unconfirmed); and 2 more in the allergy list.",
  );
});

it("does not present an empty or unloaded list as an absence of allergies", () => {
  const { rerender } = render(
    <PatientContext
      patient={patient}
      visit={visit}
      structured={chart(
        [],
        [
          {
            visit_id: "visit",
            stale: false,
            facts_hash: "h1",
            decision: "none_reported",
          },
        ],
      )}
      chartLoaded
    />,
  );
  const bar = screen.getByRole("banner");
  expect(bar).toHaveTextContent(
    "Allergies: no current entries displayed. No current allergies reported at this visit’s review.",
  );
  rerender(
    <PatientContext patient={patient} visit={visit} chartLoaded={false} />,
  );
  expect(bar).toHaveTextContent(
    "Allergies: not shown here — the chart is not loaded in this view.",
  );
  expect(bar).not.toHaveTextContent(/no (known )?allerg/i);
});
