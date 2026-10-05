import { useState } from "react";
import type {
  AvailableService,
  Chart,
  Patient,
  Visit,
  Workforce,
  Membership,
} from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
import { VisitFlow } from "./visit-flow";
import { Observations } from "@/features/clinical/observations";
import { Documentation } from "@/features/clinical/documentation";
import { FollowUp } from "@/features/care/follow-up";
import { HandoffForm } from "@/features/care/handoff";
import {
  AllergySummary,
  StructuredChart,
} from "@/features/chart/structured-chart";

export function PatientDetail({
  patient,
  visits,
  chart,
  roster,
  services,
  member,
  operations,
  sessionScope,
}: {
  patient: Patient;
  visits: Visit[];
  chart: Chart | null;
  roster: Workforce[];
  services: AvailableService[];
  member: Membership;
  operations: OperationRunner;
  sessionScope: string;
}) {
  const [tab, setTab] = useState("Overview"),
    [visitId, setVisitId] = useState(""),
    [encounterId, setEncounterId] = useState(""),
    [disposition, setDisposition] = useState("");
  const sorted = [...visits].sort((a, b) =>
    b.registered_at.localeCompare(a.registered_at),
  );
  const visit = sorted.find((v) => v.id === visitId) || sorted[0];
  const encounters =
    chart?.encounters
      .filter((e) => e.visit_id === visit?.id)
      .sort((a, b) => b.started_at.localeCompare(a.started_at)) || [];
  const encounter =
    encounters.find((e) => e.id === encounterId) || encounters[0];
  const draft =
    chart?.drafts.find(
      (d) =>
        d.encounter_id === encounter?.id &&
        d.status === "draft" &&
        d.author_id === member.id,
    ) || null;
  const scope = chart?.scopes.find(
    (s) => s.visit_id === visit?.id && s.holder_id === member.id && !s.ended_at,
  );
  const clinician = member.role === "clinician",
    registrar = member.role === "registrar";
  return (
    <section className="detail">
      <header className="patient-heading">
        <div>
          <h1>{patient.display_name}</h1>
          <p>
            {patient.mrn} ·{" "}
            {patient.identity_certainty === "patient_reported"
              ? "Patient-reported identity"
              : patient.identity_certainty.replaceAll("_", " ")}
          </p>
        </div>
        {clinician && visit ? (
          <button
            className="primary"
            disabled={
              operations.busy ||
              operations.uncertain ||
              visit.status !== "active" ||
              !scope
            }
            onClick={async () => {
              const result = await operations.execute<{ id: string }>(
                `visits/${visit.id}/encounters`,
                {},
                visit.version,
              );
              if (result) {
                setEncounterId(result.resource.id);
                setTab("Overview");
              }
            }}
          >
            New encounter
          </button>
        ) : null}
      </header>
      {registrar ? (
        <VisitFlow
          patient={patient}
          visits={visits}
          roster={roster}
          services={services}
          operations={operations}
        />
      ) : !chart ? (
        <p className="empty">Loading authorized chart…</p>
      ) : (
        <>
          <nav className="tabs" aria-label="Patient sections">
            {["Overview", "Structured chart", "Documentation", "Follow-up"].map(
              (value) => (
                <button
                  key={value}
                  className={tab === value ? "active" : ""}
                  disabled={operations.busy || operations.uncertain}
                  onClick={() => setTab(value)}
                >
                  {value}
                </button>
              ),
            )}
          </nav>
          {sorted.length > 1 ? (
            <label className="visit-picker">
              Care visit
              <select
                value={visit?.id || ""}
                disabled={operations.busy || operations.uncertain}
                onChange={(e) => {
                  setVisitId(e.target.value);
                  setEncounterId("");
                }}
              >
                {sorted.map((v) => (
                  <option key={v.id} value={v.id}>
                    {new Date(v.registered_at).toLocaleDateString()} ·{" "}
                    {v.reason}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {visit ? (
            <>
              <AllergySummary data={chart.structured} visit={visit} />
              {tab === "Overview" ? (
                <section className="current-visit">
                  <h2>Current visit</h2>
                  <dl>
                    <dt>Encounter type</dt>
                    <dd>
                      {visit.service === "outpatient"
                        ? "Outpatient"
                        : visit.service}
                    </dd>
                    <dt>Visit status</dt>
                    <dd>{visit.status.replaceAll("_", " ")}</dd>
                    <dt>Assigned clinician</dt>
                    <dd>{scope ? "Clinician" : "Care team"}</dd>
                  </dl>
                  <Observations
                    observations={chart.observations}
                    visit={visit}
                    canRecord={member.privileges.includes("observation.record")}
                    operations={operations}
                  />
                </section>
              ) : null}
              {encounters.length > 1 && tab !== "Follow-up" ? (
                <label className="visit-picker">
                  Encounter
                  <select
                    value={encounter?.id || ""}
                    disabled={operations.busy || operations.uncertain}
                    onChange={(e) => setEncounterId(e.target.value)}
                  >
                    {encounters.map((e) => (
                      <option key={e.id} value={e.id}>
                        {new Date(e.started_at).toLocaleString()} · {e.status}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {tab === "Structured chart" ? (
                <StructuredChart
                  data={chart.structured}
                  visit={visit}
                  encounter={encounter}
                  member={member}
                  ownsVisit={!!scope}
                  operations={operations}
                  scope={sessionScope}
                />
              ) : null}
              {chart.drafts
                .filter(
                  (d) =>
                    d.visit_id === visit.id &&
                    d.status === "retained_after_reassignment",
                )
                .map((d) => (
                  <article className="signed-note" key={d.id}>
                    <h3>Interrupted documentation · unsigned</h3>
                    <p className="preserve">{d.content}</p>
                    <small>
                      Retained from the previous author. Create your own
                      encounter and reviewed documentation.
                    </small>
                  </article>
                ))}
              {clinician &&
              encounter &&
              encounter.author_id === member.id &&
              (tab === "Overview" || tab === "Documentation") ? (
                <Documentation
                  key={encounter.id}
                  patient={patient}
                  encounter={encounter}
                  draft={draft}
                  signed={chart.signed_notes}
                  operations={operations}
                  onFollowup={() => setTab("Follow-up")}
                />
              ) : null}
              {clinician && tab === "Follow-up" ? (
                <>
                  <FollowUp
                    visit={visit}
                    tasks={chart.tasks}
                    operations={operations}
                    ownerId={member.id}
                  />
                  {scope ? (
                    <HandoffForm
                      scope={scope}
                      roster={roster}
                      operations={operations}
                    />
                  ) : null}
                  {visit.status === "active" ? (
                    <section className="section-rule">
                      <h2>Complete visit</h2>
                      <form
                        className="form-column"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          await operations.execute(
                            `visits/${visit.id}/complete`,
                            { disposition },
                            visit.version,
                          );
                        }}
                      >
                        <label>
                          Disposition and continuing care
                          <textarea
                            required
                            value={disposition}
                            onChange={(e) => setDisposition(e.target.value)}
                          />
                        </label>
                        <button
                          className="secondary"
                          disabled={operations.busy || operations.uncertain}
                        >
                          Complete visit
                        </button>
                      </form>
                    </section>
                  ) : null}
                </>
              ) : null}
            </>
          ) : (
            <p className="empty">No visit is available in your care scope.</p>
          )}
        </>
      )}
    </section>
  );
}
