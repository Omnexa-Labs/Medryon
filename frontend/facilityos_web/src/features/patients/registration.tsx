import { useState } from "react";
import type { Patient } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
export function Registration({
  operations,
  onCreated,
  onCancel,
}: {
  operations: OperationRunner;
  onCreated: (patient: Patient) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(""),
    [mrn, setMrn] = useState(""),
    [birth, setBirth] = useState("");
  return (
    <section className="detail">
      <h1>Register patient</h1>
      <p>A local patient record can be created without a MedAPP account.</p>
      <form
        className="form-column"
        onSubmit={async (e) => {
          e.preventDefault();
          const result = await operations.execute<Patient>("patients", {
            display_name: name,
            mrn,
            date_of_birth: birth || null,
            identity_certainty: "patient_reported",
          });
          if (result) onCreated(result.resource);
        }}
      >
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
          Local MRN
          <input
            required
            maxLength={64}
            value={mrn}
            onChange={(e) => setMrn(e.target.value)}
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
        <div className="actions">
          <button
            className="primary"
            disabled={operations.busy || operations.uncertain}
          >
            Create local record
          </button>
          <button type="button" className="secondary" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}
