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
        work transfers with the scope.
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
                  r.service === scope.service &&
                  r.privileges.includes("handoff.accept"),
              )
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.display_name ||
                    `Clinician ${r.practitioner_id.slice(0, 8)}`}
                </option>
              ))}
          </select>
        </label>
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
