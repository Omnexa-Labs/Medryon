import { useState } from "react";
import type { Patient } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";

/** Correct registered details. The MRN is an identifier and is never edited here. */
export function DemographicsForm({
  patient,
  operations,
  onDone,
  onCancel,
}: {
  patient: Patient;
  operations: OperationRunner;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(patient.display_name),
    [birth, setBirth] = useState(patient.date_of_birth || ""),
    [sex, setSex] = useState(patient.sex || "unknown"),
    [certainty, setCertainty] = useState(patient.identity_certainty),
    [reason, setReason] = useState("");
  return (
    <form
      className="chart-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const result = await operations.execute(
          `patients/${patient.id}/demographics`,
          {
            display_name: name,
            date_of_birth: birth || null,
            sex,
            identity_certainty: certainty,
            reason,
          },
          patient.version,
        );
        if (result) onDone();
      }}
    >
      <h3>Correct registered details</h3>
      <p>
        The earlier details and your reason are kept. Corrected details are
        compared with other records again.
      </p>
      <fieldset className="chart-fields">
        <label>
          Patient name
          <input
            required
            maxLength={160}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Date of birth, if known
          <input
            type="date"
            value={birth}
            onChange={(e) => setBirth(e.target.value)}
          />
        </label>
        <label>
          Sex
          <select value={sex} onChange={(e) => setSex(e.target.value)}>
            <option value="unknown">Not recorded</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
            <option value="other">Other</option>
          </select>
        </label>
        <label>
          How was identity established?
          <select
            value={certainty}
            onChange={(e) => setCertainty(e.target.value)}
          >
            <option value="patient_reported">Stated by the patient</option>
            <option value="document_verified">
              Checked against a document
            </option>
            <option value="unknown">Unknown or temporary identity</option>
          </select>
        </label>
        <label>
          Reason for the correction
          <input
            required
            maxLength={2000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
      </fieldset>
      <div className="actions">
        <button
          className="secondary"
          disabled={operations.busy || operations.uncertain}
        >
          Save correction
        </button>
        <button type="button" className="quiet" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
