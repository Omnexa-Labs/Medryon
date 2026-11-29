import type { ReactNode } from "react";
import type { Patient, Visit } from "@/lib/types";
import { AcuityLabel } from "@/features/frontdoor/triage";
import { allergyStatus } from "@/features/chart/structured-chart";
import type { StructuredChart } from "@/features/chart/types";

/** How many allergy entries the bar names before pointing at the full list. */
const SHOWN = 3;

/**
 * Who the open record belongs to, kept on screen while its sections scroll.
 *
 * It repeats, in short form, what the patient heading and the allergy summary say; it
 * never states more than they do. Without a loaded chart the allergy line says so
 * instead of implying that nothing is recorded.
 */
export function PatientContext({
  patient,
  visit,
  structured,
  chartLoaded,
  action,
}: {
  patient: Patient;
  visit?: Visit;
  /** `undefined` while the chart is loading or for roles without chart access. */
  structured?: StructuredChart;
  chartLoaded: boolean;
  action?: ReactNode;
}) {
  const allergies =
    chartLoaded && visit ? allergyStatus(structured, visit) : null;
  const identity =
    patient.identity_certainty === "patient_reported"
      ? "Patient-reported identity"
      : patient.identity_certainty.replaceAll("_", " ");
  return (
    <header className="patient-context" aria-label="Patient context">
      <div className="patient-context-identity">
        <h1>{patient.display_name}</h1>
        <p>
          {patient.mrn} · {identity}
          {patient.date_of_birth ? ` · born ${patient.date_of_birth}` : ""}
          {patient.sex && patient.sex !== "unknown" ? ` · ${patient.sex}` : ""}
        </p>
        {allergies ? (
          <p className="patient-context-allergies">
            <strong>Allergies:</strong>{" "}
            {allergies.concerns.length ? (
              <>
                {allergies.concerns
                  .slice(0, SHOWN)
                  .map((f) => `${f.label} (${f.certainty})`)
                  .join("; ")}
                {allergies.concerns.length > SHOWN
                  ? `; and ${allergies.concerns.length - SHOWN} more in the allergy list`
                  : ""}
                .
              </>
            ) : (
              "no current entries displayed."
            )}{" "}
            {allergies.review}
          </p>
        ) : chartLoaded ? null : (
          <p className="patient-context-allergies">
            <strong>Allergies:</strong> not shown here — the chart is not loaded
            in this view.
          </p>
        )}
      </div>
      <div className="patient-context-side">
        {visit ? <AcuityLabel visit={visit} /> : null}
        {action}
      </div>
    </header>
  );
}
