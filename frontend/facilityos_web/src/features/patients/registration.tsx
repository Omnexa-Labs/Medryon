import { useState } from "react";
import { query } from "@/lib/api";
import type { Patient } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
import {
  identifierSystems,
  matchReasons,
  type IdentifierInput,
  type MatchCandidate,
  type PatientSummary,
} from "@/features/frontdoor/types";

/** Registration shows every similar record before a new one can be created. */
export function Registration({
  operations,
  onCreated,
  onCancel,
  onExisting,
  scope,
}: {
  operations: OperationRunner;
  onCreated: (patient: Patient) => void;
  onCancel: () => void;
  onExisting: (patient: PatientSummary) => void;
  scope: string;
}) {
  const [name, setName] = useState(""),
    [mrn, setMrn] = useState(""),
    [birth, setBirth] = useState(""),
    [sex, setSex] = useState("unknown"),
    [certainty, setCertainty] = useState("patient_reported"),
    [values, setValues] = useState<Record<string, string>>({}),
    [candidates, setCandidates] = useState<MatchCandidate[] | null>(null),
    [reason, setReason] = useState(""),
    [checking, setChecking] = useState(false),
    [error, setError] = useState("");
  const identifiers: IdentifierInput[] = Object.entries(values)
    .filter(([, value]) => value.trim())
    .map(([system, value]) => ({ system, value: value.trim() }));
  const busy = operations.busy || operations.uncertain || checking;
  // Any changed detail makes an earlier comparison stale.
  const edit =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setCandidates(null);
    };
  async function create(found: MatchCandidate[]) {
    const result = await operations.execute<Patient>("patients", {
      display_name: name,
      mrn,
      date_of_birth: birth || null,
      identity_certainty: certainty,
      sex,
      identifiers,
      acknowledged_candidates: found.map((c) => c.patient.id),
      duplicate_review_reason: found.length ? reason : "",
    });
    if (result) onCreated(result.resource);
    // The server compares again; after a refusal the shown list may be out of date.
    else setCandidates(null);
  }
  return (
    <section className="detail">
      <h1>Register patient</h1>
      <p>A local patient record can be created without a MedAPP account.</p>
      <form
        className="form-column"
        onSubmit={async (e) => {
          e.preventDefault();
          if (candidates?.length) return create(candidates);
          setChecking(true);
          setError("");
          try {
            const found = await query<{
              items: MatchCandidate[];
              truncated: boolean;
            }>("patients/matches", scope, {
              display_name: name,
              date_of_birth: birth || null,
              identifiers,
            });
            if (found.truncated)
              setError(
                "Many similar records exist. Add a date of birth or an identifier to narrow them.",
              );
            else if (found.items.length) setCandidates(found.items);
            else await create([]);
          } catch (failure) {
            setError(
              failure instanceof Error
                ? failure.message
                : "Existing records could not be checked.",
            );
          } finally {
            setChecking(false);
          }
        }}
      >
        <label>
          Patient name
          <input
            required
            maxLength={160}
            value={name}
            onChange={(e) => edit(setName)(e.target.value)}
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
            onChange={(e) => edit(setBirth)(e.target.value)}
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
        {Object.entries(identifierSystems).map(([system, label]) => (
          <label key={system}>
            {label}, if available
            <input
              maxLength={64}
              value={values[system] || ""}
              onChange={(e) =>
                edit(setValues)({ ...values, [system]: e.target.value })
              }
            />
          </label>
        ))}
        {candidates?.length ? (
          <section className="allergy-summary" aria-label="Possible duplicates">
            <h2>Similar records already exist</h2>
            <p>
              Open the existing record if this is the same person. A new record
              stays flagged for identity review.
            </p>
            {candidates.map((c) => (
              <article className="chart-fact" key={c.patient.id}>
                <h3>
                  {c.patient.display_name} · {c.patient.mrn}
                </h3>
                <p>
                  {c.patient.date_of_birth
                    ? `Born ${c.patient.date_of_birth}`
                    : "Date of birth not recorded"}
                  {c.patient.record_status === "duplicate"
                    ? " · marked as a duplicate record"
                    : ""}
                </p>
                <small>
                  {c.reasons.map((r) => matchReasons[r] || r).join("; ")}
                </small>
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => onExisting(c.patient)}
                >
                  Open this record
                </button>
              </article>
            ))}
            <label>
              Why is a new record needed?
              <textarea
                required
                maxLength={2000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          </section>
        ) : null}
        {error ? (
          <p className="error-text" role="alert">
            {error}
          </p>
        ) : null}
        <div className="actions">
          <button className="primary" disabled={busy}>
            {candidates?.length
              ? "Create a separate record"
              : "Check and create local record"}
          </button>
          <button type="button" className="secondary" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}
