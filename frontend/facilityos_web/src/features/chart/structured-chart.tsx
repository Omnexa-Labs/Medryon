import { useState } from "react";
import type { Encounter, Membership, Visit } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
import { FactForm } from "./fact-form";
import { FactEvidence, FactHistory } from "./fact-history";
import { SectionReview } from "./section-review";
import {
  currentConcern,
  sections,
  type ChartFact,
  type ChartSection,
  type Section,
  type StructuredChart as Data,
} from "./types";

/** The allergy facts and review state shown for a visit, in one place for every view. */
export function allergyStatus(data: Data | undefined, visit: Visit) {
  const section = data?.allergy;
  const concerns = section?.items.filter(currentConcern) ?? [];
  const review = section?.reviews.find((r) => r.visit_id === visit.id);
  const current =
    review && !review.stale && review.facts_hash === section?.facts_hash;
  return {
    concerns,
    review: !current
      ? "Not reviewed for this visit or review is out of date."
      : review.decision === "none_reported"
        ? "No current allergies reported at this visit’s review."
        : review.decision === "unable_to_review"
          ? "Unable to complete allergy review."
          : "Allergy list reviewed for this visit.",
  };
}

export function AllergySummary({ data, visit }: { data?: Data; visit: Visit }) {
  const { concerns, review } = allergyStatus(data, visit);
  return (
    <aside className="allergy-summary" aria-label="Allergy summary">
      <strong>Allergies</strong>
      {concerns.length ? (
        <ul>
          {concerns.map((f) => (
            <li key={f.id}>
              {f.label} · {f.reaction} · {f.certainty}
            </li>
          ))}
        </ul>
      ) : (
        <p>
          No current allergy entries displayed. Allergy status requires an
          explicit review.
        </p>
      )}
      <small>{review}</small>
    </aside>
  );
}

export function StructuredChart({
  data,
  visit,
  encounter,
  member,
  ownsVisit,
  operations,
  scope,
}: {
  data?: Data;
  visit: Visit;
  encounter?: Encounter;
  member: Membership;
  ownsVisit: boolean;
  operations: OperationRunner;
  scope: string;
}) {
  if (!data)
    return (
      <p className="empty">
        Structured chart is unavailable. Reload before recording or reviewing
        facts.
      </p>
    );
  const care =
    ["active", "registered"].includes(visit.status) &&
    (member.role === "nurse" ? member.service === visit.service : ownsVisit);
  return (
    <section
      className="structured-chart"
      aria-label="Structured outpatient chart"
    >
      <h2>Structured chart</h2>
      <p>
        Longitudinal facts recorded at this facility. Separate or conflicting
        reports remain visible until a clinician resolves them.
      </p>
      {(Object.keys(sections) as Section[]).map((section) => (
        <FactSection
          key={`${visit.id}-${section}-${encounter?.id ?? "none"}`}
          section={section}
          data={data[section]}
          visit={visit}
          encounter={encounter}
          member={member}
          operations={operations}
          scope={scope}
          canWrite={care && member.privileges.includes(`${section}.record`)}
        />
      ))}
    </section>
  );
}

function FactSection({
  section,
  data,
  visit,
  encounter,
  member,
  operations,
  canWrite,
  scope,
}: {
  section: Section;
  data: ChartSection;
  visit: Visit;
  encounter?: Encounter;
  member: Membership;
  operations: OperationRunner;
  canWrite: boolean;
  scope: string;
}) {
  const [editing, setEditing] = useState<ChartFact | "new" | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const busy = operations.busy || operations.uncertain;
  const editStillCurrent =
    editing === "new" || data.items.some((r) => r.id === editing?.id);
  return (
    <section className="section-rule" aria-label={sections[section].title}>
      <header className="chart-section-heading">
        <h2>{sections[section].title}</h2>
        {canWrite ? (
          <button
            className="secondary"
            disabled={busy || !!editing}
            onClick={() => setEditing("new")}
          >
            Add entry
          </button>
        ) : null}
      </header>
      {data.items.length === 0 ? (
        <p className="empty">
          No entries recorded. This does not establish a negative history.
        </p>
      ) : null}
      <div className="chart-facts">
        {data.items.map((fact) => (
          <article
            className={`chart-fact ${fact.status === "entered_in_error" ? "chart-error-entry" : ""}`}
            key={fact.id}
          >
            <h3>{fact.label}</h3>
            <FactEvidence fact={fact} />
            <div className="inline-form">
              {canWrite &&
              !fact.origin_mrn &&
              (member.role !== "nurse" ||
                (fact.performer_role === "nurse" &&
                  fact.certainty === "unconfirmed")) ? (
                <button
                  className="secondary"
                  disabled={busy || !!editing}
                  onClick={() => setEditing(fact)}
                >
                  Correct entry
                </button>
              ) : null}
              <button
                className="text-button"
                disabled={busy}
                onClick={() =>
                  setHistoryId(historyId === fact.id ? null : fact.id)
                }
              >
                {historyId === fact.id ? "Hide history" : "View history"}
              </button>
            </div>
            {historyId === fact.id ? (
              <FactHistory
                key={fact.id}
                fact={fact}
                section={section}
                scope={scope}
              />
            ) : null}
          </article>
        ))}
      </div>
      {editing && canWrite ? (
        editStillCurrent ? (
          <FactForm
            key={typeof editing === "string" ? "new" : editing.id}
            section={section}
            previous={editing === "new" ? undefined : editing}
            visit={visit}
            encounter={encounter}
            member={member}
            operations={operations}
            onDone={() => setEditing(null)}
          />
        ) : (
          <p role="alert">
            This entry changed.{" "}
            <button disabled={busy} onClick={() => setEditing(null)}>
              Dismiss the old edit
            </button>
          </p>
        )
      ) : null}
      <SectionReview
        key={data.facts_hash}
        data={data}
        section={section}
        visit={visit}
        member={member}
        operations={operations}
        canWrite={canWrite && !editing}
      />
    </section>
  );
}
