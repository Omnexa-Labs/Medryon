import { useState } from "react";
import type { Visit } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
import { acuities, type Triage } from "./types";

const levels: Record<string, string> = {
  alert: "Alert",
  voice: "Responds to voice",
  pain: "Responds to pain",
  unresponsive: "Unresponsive",
};

export function AcuityLabel({ visit }: { visit: Visit }) {
  return (
    <span className={`acuity ${visit.acuity || "untriaged"}`}>
      {visit.acuity ? acuities[visit.acuity] || visit.acuity : "Not triaged"}
    </span>
  );
}

/** A manual assessment. The category is the professional's choice; nothing is scored. */
export function TriageForm({
  visit,
  previous,
  operations,
  onDone,
}: {
  visit: Visit;
  previous: Triage | null;
  operations: OperationRunner;
  onDone?: () => void;
}) {
  const [complaint, setComplaint] = useState(previous?.chief_complaint || ""),
    [duration, setDuration] = useState(previous?.duration || ""),
    [acuity, setAcuity] = useState(""),
    [reason, setReason] = useState(""),
    [consciousness, setConsciousness] = useState(""),
    [pain, setPain] = useState(""),
    [flags, setFlags] = useState(""),
    [population, setPopulation] = useState("");
  return (
    <form
      className="chart-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const result = await operations.execute(
          `visits/${visit.id}/triage`,
          {
            chief_complaint: complaint,
            duration,
            acuity,
            acuity_reason: reason,
            consciousness,
            pain_score: pain === "" ? null : Number(pain),
            red_flags: flags,
            population_note: population,
          },
          visit.version,
        );
        if (result) onDone?.();
      }}
    >
      <h3>{previous ? "Reassess triage" : "Record triage"}</h3>
      <fieldset className="chart-fields">
        <label>
          Main complaint
          <textarea
            required
            maxLength={2000}
            value={complaint}
            onChange={(e) => setComplaint(e.target.value)}
          />
        </label>
        <label>
          Duration
          <input
            required
            maxLength={160}
            placeholder="For example: 2 days"
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
          />
        </label>
        <label>
          Triage category
          <select
            required
            value={acuity}
            onChange={(e) => setAcuity(e.target.value)}
          >
            <option value="">Choose a category</option>
            {Object.entries(acuities).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Level of consciousness
          <select
            required
            value={consciousness}
            onChange={(e) => setConsciousness(e.target.value)}
          >
            <option value="">Choose a level</option>
            {Object.entries(levels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Pain score (0–10), if assessed
          <input
            type="number"
            min={0}
            max={10}
            step={1}
            value={pain}
            onChange={(e) => setPain(e.target.value)}
          />
        </label>
        <label>
          Warning signs, if any
          <input
            maxLength={2000}
            value={flags}
            onChange={(e) => setFlags(e.target.value)}
          />
        </label>
        <label>
          Pregnancy, age or other relevant context
          <input
            maxLength={2000}
            value={population}
            onChange={(e) => setPopulation(e.target.value)}
          />
        </label>
        <label>
          {previous
            ? "Reason for reassessment"
            : "Reason for category, if helpful"}
          <input
            required={!!previous}
            maxLength={2000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <button
          className="primary"
          disabled={operations.busy || operations.uncertain}
        >
          Save triage
        </button>
      </fieldset>
    </form>
  );
}

export function TriageSummary({
  triage,
  visit,
  canRecord,
  operations,
}: {
  triage: Triage[];
  visit: Visit;
  canRecord: boolean;
  operations: OperationRunner;
}) {
  const [editing, setEditing] = useState(false);
  const entries = triage
    .filter((t) => t.visit_id === visit.id)
    .sort((a, b) => b.revision - a.revision);
  const latest = entries[0] || null;
  const open = ["registered", "active"].includes(visit.status);
  return (
    <section className="section-rule">
      <div className="chart-section-heading">
        <h2>Triage</h2>
        {canRecord && open && latest && !editing ? (
          <button
            className="secondary"
            disabled={operations.busy || operations.uncertain}
            onClick={() => setEditing(true)}
          >
            Reassess
          </button>
        ) : null}
      </div>
      {latest ? (
        <article className="chart-fact">
          <h3>
            <AcuityLabel visit={{ ...visit, acuity: latest.acuity }} /> ·{" "}
            {latest.chief_complaint}
          </h3>
          <p>
            Duration: {latest.duration} ·{" "}
            {levels[latest.consciousness] || latest.consciousness}
            {latest.pain_score === null
              ? ""
              : ` · Pain ${latest.pain_score}/10`}
          </p>
          {latest.red_flags ? <p>Warning signs: {latest.red_flags}</p> : null}
          {latest.population_note ? (
            <p>Context: {latest.population_note}</p>
          ) : null}
          {latest.acuity_reason ? <p>Reason: {latest.acuity_reason}</p> : null}
          <small>
            {latest.performer_name} ({latest.performer_role}) ·{" "}
            {new Date(latest.recorded_at).toLocaleString()}
            {entries.length > 1
              ? ` · assessment ${latest.revision} of ${entries.length}`
              : ""}
          </small>
        </article>
      ) : (
        <p className="empty">No triage recorded for this visit.</p>
      )}
      {entries.slice(1).map((t) => (
        <article className="chart-fact chart-error-entry" key={t.id}>
          <small>
            Earlier assessment {t.revision}: {acuities[t.acuity] || t.acuity} ·{" "}
            {t.chief_complaint} · {t.performer_name} ·{" "}
            {new Date(t.recorded_at).toLocaleString()}
          </small>
        </article>
      ))}
      {canRecord && open && (!latest || editing) ? (
        <TriageForm
          key={latest?.id || "first"}
          visit={visit}
          previous={latest}
          operations={operations}
          onDone={() => setEditing(false)}
        />
      ) : null}
    </section>
  );
}
