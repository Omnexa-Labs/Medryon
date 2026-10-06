import { useState } from "react";
import type { Patient } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
import type { PatientLink } from "./types";

/** Staff start or end a link. Only the account holder can name the account, by the code. */
export function MedappLink({
  patient,
  links,
  operations,
  onDone,
}: {
  patient: Patient;
  links: PatientLink[];
  operations: OperationRunner;
  onDone: () => void;
}) {
  const [code, setCode] = useState(""),
    [ending, setEnding] = useState(false),
    [reason, setReason] = useState("");
  const busy = operations.busy || operations.uncertain;
  const current = links.find((l) => l.status !== "ended");
  // An expired code can no longer be confirmed; it is replaced on the next request.
  const expired =
    current?.status === "pending" && new Date(current.expires_at) <= new Date();
  return (
    <section className="section-rule" aria-label="MedAPP account link">
      <h2>MedAPP account</h2>
      <p>
        {current?.status === "active"
          ? `Linked since ${new Date(current.confirmed_at!).toLocaleString()}. Nothing is imported or shared by the link itself.`
          : current && !expired
            ? "A link code is waiting for the patient to confirm in MedAPP."
            : "Not linked. Care here does not need a MedAPP account."}
      </p>
      {code ? (
        <p className="allergy-summary" role="status">
          Link code: <strong>{code}</strong>. Give it to the patient now. It
          works once, for 15 minutes, and is not shown again.
        </p>
      ) : null}
      {!current || expired ? (
        <button
          className="secondary"
          disabled={busy || patient.record_status === "duplicate"}
          onClick={async () => {
            const result = await operations.execute<PatientLink>(
              `patients/${patient.id}/medapp-link`,
              {},
              patient.version,
            );
            if (result) {
              setCode(
                (result as unknown as { link_code?: string }).link_code || "",
              );
              onDone();
            }
          }}
        >
          Create link code
        </button>
      ) : ending ? (
        <form
          className="inline-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const result = await operations.execute(
              `patient-links/${current.id}/end`,
              { reason },
              current.version,
            );
            if (result) {
              setEnding(false);
              setCode("");
              onDone();
            }
          }}
        >
          <label>
            Reason for ending the link
            <input
              required
              maxLength={2000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <button className="secondary" disabled={busy}>
            Confirm end of link
          </button>
        </form>
      ) : (
        <button
          className="quiet"
          disabled={busy}
          onClick={() => setEnding(true)}
        >
          {current.status === "active" ? "End link" : "Cancel link code"}
        </button>
      )}
      {links
        .filter((l) => l.status === "ended")
        .map((l) => (
          <small key={l.id}>
            Ended {new Date(l.ended_at!).toLocaleString()}
            {l.ended_by === "account_holder"
              ? " by the account holder"
              : ""}: {l.ended_reason}
          </small>
        ))}
    </section>
  );
}
