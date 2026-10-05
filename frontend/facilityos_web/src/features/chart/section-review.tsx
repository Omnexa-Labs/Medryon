import type { Membership, Visit } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
import {
  currentConcern,
  readable,
  type ChartSection,
  type Section,
} from "./types";

export function SectionReview({
  data,
  section,
  visit,
  member,
  operations,
  canWrite,
}: {
  data: ChartSection;
  section: Section;
  visit: Visit;
  member: Membership;
  operations: OperationRunner;
  canWrite: boolean;
}) {
  const review = data.reviews.find((r) => r.visit_id === visit.id);
  const stale =
    review && (review.stale || review.facts_hash !== data.facts_hash);
  return (
    <section className="chart-review" aria-label="Section review">
      <h3>Review for selected visit</h3>
      {!review ? (
        <p>
          Not reviewed for this visit. An empty list does not mean none known.
        </p>
      ) : (
        <>
          <p className={stale ? "chart-warning" : ""}>
            {stale
              ? "Needs review again — the facts changed. Previous decision: "
              : ""}
            {review.decision === "none_reported"
              ? "No current items reported"
              : review.decision === "unable_to_review"
                ? "Unable to review"
                : "List reviewed"}
            {review.performer_role === "nurse"
              ? " · Nursing review of reported information"
              : " · Clinician review"}
          </p>
          <small>
            {review.performer_name} ·{" "}
            {new Date(review.recorded_at).toLocaleString()}
          </small>
          <p>
            {readable(review.source)}: {review.source_detail}
          </p>
        </>
      )}
      {canWrite && member.privileges.includes("chart.review") ? (
        <form
          className="form-column"
          aria-label="Review chart section"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget,
              values = new FormData(form);
            const result = await operations.execute(
              `visits/${visit.id}/chart-reviews`,
              {
                section,
                facts_hash: data.facts_hash,
                decision: values.get("decision"),
                source: values.get("source"),
                source_detail: values.get("source_detail"),
              },
              visit.version,
            );
            if (result) form.reset();
          }}
        >
          <fieldset
            disabled={operations.busy || operations.uncertain}
            className="chart-fields"
          >
            <label>
              Review decision
              <select name="decision" required defaultValue="">
                <option value="" disabled>
                  Choose a decision
                </option>
                <option value="reviewed" disabled={!data.items.length}>
                  I reviewed this list
                </option>
                <option
                  value="none_reported"
                  disabled={data.items.some(currentConcern)}
                >
                  No current items reported
                </option>
                <option value="unable_to_review">Unable to review</option>
              </select>
            </label>
            <label>
              Review source
              <select name="source">
                {[
                  "patient",
                  "caregiver",
                  "document",
                  ...(member.role === "clinician" ? ["clinician"] : []),
                ].map((v) => (
                  <option key={v} value={v}>
                    {readable(v)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Review details
              <textarea name="source_detail" required maxLength={2000} />
            </label>
            <button className="secondary">Record section review</button>
          </fieldset>
        </form>
      ) : null}
    </section>
  );
}
