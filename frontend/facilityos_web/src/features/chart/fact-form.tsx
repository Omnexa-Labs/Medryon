import { useState } from "react";
import type { Encounter, Membership, Visit } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
import { readable, sections, type ChartFact, type Section } from "./types";

const commonFields = [
  "label",
  "certainty",
  "source",
  "source_detail",
  "effective_at",
  "code_system",
  "code",
  "code_version",
] as const;
const detailFields: Record<Section, (keyof ChartFact)[]> = {
  allergy: ["reaction", "severity"],
  medication: ["dose", "route", "frequency"],
  history: ["category", "detail"],
  condition: ["classification", "encounter_id"],
};
function localTime(value?: string) {
  const date = value ? new Date(value) : new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

export function FactForm({
  section,
  previous,
  visit,
  encounter,
  member,
  operations,
  onDone,
}: {
  section: Section;
  previous?: ChartFact;
  visit: Visit;
  encounter?: Encounter;
  member: Membership;
  operations: OperationRunner;
  onDone: () => void;
}) {
  const [status, setStatus] = useState(
    previous?.status ?? sections[section].statuses[0],
  );
  const [classification, setClassification] = useState(
    previous?.classification ?? "problem",
  );
  const [error, setError] = useState("");
  const nurse = member.role === "nurse",
    busy = operations.busy || operations.uncertain;
  const tombstone = status === "entered_in_error";
  const canDiagnose =
    encounter?.author_id === member.id && encounter.status === "in_progress";
  const text = (
    name: keyof ChartFact,
    title: string,
    fallback = "",
    max = 160,
  ) => (
    <label key={name}>
      {title}
      <input
        name={name}
        required
        maxLength={max}
        defaultValue={String(previous?.[name] ?? fallback)}
      />
    </label>
  );
  const select = (name: keyof ChartFact, title: string, values: string[]) => (
    <label>
      {title}
      <select name={name} defaultValue={String(previous?.[name] ?? values[0])}>
        {values.map((v) => (
          <option key={v} value={v}>
            {readable(v)}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <form
      className="chart-form"
      aria-label={previous ? "Correct chart entry" : "New chart entry"}
      onSubmit={async (e) => {
        e.preventDefault();
        setError("");
        const data = new FormData(e.currentTarget);
        const body: Record<string, unknown> = {};
        for (const name of [...commonFields, ...detailFields[section]]) {
          body[name] = tombstone && previous ? previous[name] : data.get(name);
        }
        if (!tombstone) {
          const effective = new Date(String(body.effective_at));
          if (!Number.isFinite(effective.getTime())) {
            setError("Choose an effective date and time.");
            return;
          }
          body.effective_at = effective.toISOString();
          for (const name of ["code_system", "code", "code_version"])
            body[name] = body[name] || null;
          if (section === "condition") {
            body.classification = classification;
            body.encounter_id =
              previous?.encounter_id ??
              (classification === "encounter_diagnosis" ? encounter?.id : null);
          }
        }
        body.status = status;
        body.amends_id = previous?.id ?? null;
        body.correction_reason = previous
          ? String(data.get("correction_reason") ?? "")
          : "";
        const result = await operations.execute(
          `visits/${visit.id}/${sections[section].route}`,
          body,
          visit.version,
        );
        if (result) onDone();
      }}
    >
      <h3>{previous ? "Correct chart entry" : "New chart entry"}</h3>
      {section === "medication" ? (
        <p>
          Record what the patient reports using. This does not issue or change a
          prescription.
        </p>
      ) : null}
      <fieldset disabled={busy || tombstone} className="chart-fields">
        {text(
          "label",
          section === "allergy"
            ? "Substance"
            : section === "medication"
              ? "Medication name"
              : "Description",
        )}
        {select(
          "certainty",
          "Certainty",
          nurse ? ["unconfirmed"] : ["unconfirmed", "confirmed", "refuted"],
        )}
        {section === "allergy" ? (
          <>
            {text("reaction", "Reported reaction", "", 2000)}
            {select("severity", "Reported severity", [
              "unknown",
              "mild",
              "moderate",
              "severe",
            ])}
          </>
        ) : null}
        {section === "medication" ? (
          <>
            {text("dose", "Reported dose", "Unknown")}
            {text("route", "Reported route", "Unknown")}
            {text("frequency", "Reported frequency", "Unknown")}
          </>
        ) : null}
        {section === "history" ? (
          <>
            {select("category", "History category", [
              "medical",
              "surgical",
              "family",
              "social",
            ])}
            {text("detail", "History details", "", 2000)}
          </>
        ) : null}
        {section === "condition" ? (
          <label>
            Entry type
            <select
              value={classification}
              disabled={!!previous}
              onChange={(e) => setClassification(e.target.value)}
            >
              <option value="problem">Longitudinal problem</option>
              {canDiagnose ||
              previous?.classification === "encounter_diagnosis" ? (
                <option value="encounter_diagnosis">
                  Diagnosis for selected encounter
                </option>
              ) : null}
            </select>
          </label>
        ) : null}
        {select(
          "source",
          "Source",
          nurse
            ? ["patient", "caregiver", "document"]
            : ["patient", "caregiver", "document", "clinician"],
        )}
        {text("source_detail", "Source details", "", 2000)}
        <label>
          Effective date and time
          <input
            name="effective_at"
            type="datetime-local"
            required
            defaultValue={localTime(previous?.effective_at)}
            max={localTime()}
          />
        </label>
        <details className="chart-coding">
          <summary>Optional external code</summary>
          <p>
            Manually supplied codes remain unvalidated. Supply all three fields.
          </p>
          {(
            [
              ["code_system", "Code system"],
              ["code", "Code"],
              ["code_version", "Code version"],
            ] as const
          ).map(([name, title]) => (
            <label key={name}>
              {title}
              <input
                name={name}
                maxLength={160}
                defaultValue={previous?.[name] ?? ""}
              />
            </label>
          ))}
        </details>
      </fieldset>
      <label>
        Status
        <select
          value={status}
          disabled={busy}
          onChange={(e) => setStatus(e.target.value)}
        >
          {[
            ...sections[section].statuses,
            ...(previous ? ["entered_in_error"] : []),
          ].map((v) => (
            <option key={v} value={v}>
              {readable(v)}
            </option>
          ))}
        </select>
      </label>
      {previous ? (
        <>
          <p>The original entry remains in the correction history.</p>
          <label>
            Correction reason
            <textarea
              name="correction_reason"
              required
              maxLength={2000}
              disabled={busy}
            />
          </label>
        </>
      ) : null}
      {tombstone ? (
        <p>
          Marks this entry as recorded in error and preserves its original
          content.
        </p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      <div className="inline-form">
        <button className="primary" disabled={busy}>
          Save chart entry
        </button>
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={onDone}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
