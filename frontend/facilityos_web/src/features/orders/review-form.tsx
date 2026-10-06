import { useState } from "react";
import type { ResultReview } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";

/** The owner answers one result version: seen, then the action taken or why none is needed. */
export function ReviewForm({
  review,
  operations,
}: {
  review: ResultReview;
  operations: OperationRunner;
}) {
  const [outcome, setOutcome] = useState(""),
    [evidence, setEvidence] = useState("");
  const busy = operations.busy || operations.uncertain;
  return (
    <div className="chart-review">
      <h3>
        {review.critical ? "Critical result: " : ""}
        {review.status === "open"
          ? "awaiting your acknowledgement"
          : "acknowledged, awaiting your decision"}
      </h3>
      {review.status === "open" ? (
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            operations.execute(
              `result-reviews/${review.id}/acknowledge`,
              {},
              review.version,
            )
          }
        >
          Acknowledge result
        </button>
      ) : null}
      <form
        className="form-column"
        onSubmit={async (e) => {
          e.preventDefault();
          const result = await operations.execute(
            `result-reviews/${review.id}/resolve`,
            { outcome, evidence },
            review.version,
          );
          if (result) setEvidence("");
        }}
      >
        <label>
          Decision
          <select
            required
            value={outcome}
            onChange={(e) => setOutcome(e.target.value)}
          >
            <option value="">Choose a decision</option>
            <option value="action_taken">Action taken</option>
            <option value="no_action">No action needed</option>
          </select>
        </label>
        <label>
          {outcome === "no_action"
            ? "Why no action is needed"
            : "What was done"}
          <textarea
            required
            maxLength={2000}
            value={evidence}
            onChange={(e) => setEvidence(e.target.value)}
          />
        </label>
        <button className="secondary" disabled={busy}>
          Close result review
        </button>
      </form>
    </div>
  );
}
