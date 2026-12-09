import { useState } from "react";
import type { Scope, Workforce } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
export function HandoffForm({
  scope,
  roster,
  operations,
  onMoreRoster,
}: {
  scope: Scope;
  roster: Workforce[];
  operations: OperationRunner;
  onMoreRoster?: () => void;
}) {
  const [receiver, setReceiver] = useState(""),
    [summary, setSummary] = useState("");
  return (
    <section className="section-rule">
      <h2>Transfer local responsibility</h2>
      <p>
        You retain responsibility until the receiving clinician accepts. Open
        work transfers with the scope. This transfers care responsibility within
        this institution; a consultation or a laboratory request has its own
        service duty.
      </p>
      <form
        className="form-column"
        onSubmit={async (e) => {
          e.preventDefault();
          const result = await operations.execute(
            `responsibility-scopes/${scope.id}/handoffs`,
            { receiver_id: receiver, summary },
            scope.version,
          );
          if (result) {
            setSummary("");
            setReceiver("");
          }
        }}
      >
        <label>
          Receiving clinician
          <select
            required
            value={receiver}
            onChange={(e) => setReceiver(e.target.value)}
          >
            <option value="">Choose clinician</option>
            {roster
              .filter(
                (r) =>
                  r.role === "clinician" &&
                  r.id !== scope.holder_id &&
                  r.privileges.includes("handoff.accept") &&
                  r.privileges.includes("encounter.start"),
              )
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.display_name ||
                    `Clinician ${r.practitioner_id.slice(0, 8)}`}{" "}
                  · {r.service}
                </option>
              ))}
          </select>
        </label>
        {receiver ? (
          <p role="status">
            From {scope.service} to{" "}
            {roster.find((r) => r.id === receiver)?.service}. The receiver must
            confirm the destination and accept unfinished work. Physical arrival
            is recorded separately.
          </p>
        ) : null}
        {onMoreRoster ? (
          <button
            type="button"
            className="quiet"
            disabled={operations.busy || operations.uncertain}
            onClick={onMoreRoster}
          >
            Load more clinicians
          </button>
        ) : null}
        <label>
          Handoff summary
          <textarea
            required
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            maxLength={4000}
          />
        </label>
        <button
          className="secondary"
          disabled={operations.busy || operations.uncertain}
        >
          Offer handoff
        </button>
      </form>
    </section>
  );
}
