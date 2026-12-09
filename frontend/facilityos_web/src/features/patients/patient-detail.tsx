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
import { PatientContext } from "./patient-context";
import { Observations } from "@/features/clinical/observations";
import { Documentation } from "@/features/clinical/documentation";
import { FollowUp } from "@/features/care/follow-up";
import { HandoffForm } from "@/features/care/handoff";
import { IdentityPanel } from "@/features/frontdoor/identity-panel";
import { TriageSummary } from "@/features/frontdoor/triage";
import { OrdersPanel } from "@/features/orders/orders-panel";
import { PrescriptionsPanel } from "@/features/prescribing/prescriptions-panel";
import { PatientAppointments } from "@/features/scheduling/patient-appointments";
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
  initialTab,
  onVisit,
  onMoreVisits,
  onMoreRoster,
  onPatient,
}: {
  patient: Patient;
  visits: Visit[];
  chart: Chart | null;
  roster: Workforce[];
  services: AvailableService[];
  member: Membership;
  operations: OperationRunner;
  sessionScope: string;
  /** The section a work item points at; the record otherwise opens on Overview. */
  initialTab?: string;
  onVisit?: (id: string) => void;
  onMoreVisits?: () => void;
  onMoreRoster?: () => void;
  onPatient?: (patient: Patient) => void;
}) {
  const [tab, setTab] = useState(initialTab ?? "Overview"),
    [encounterId, setEncounterId] = useState(""),
    [disposition, setDisposition] = useState("");
  const sorted = [...visits].sort((a, b) =>
    b.registered_at.localeCompare(a.registered_at),
  );
  // The chart carries one visit's records; choosing another visit reloads it.
  const visit = sorted.find((v) => v.id === chart?.visit_id) || sorted[0];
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
      <PatientContext
        patient={patient}
        visit={registrar ? undefined : visit}
        structured={chart?.structured}
        chartLoaded={!registrar && !!chart}
        action={
          clinician && visit ? (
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
          ) : null
        }
      />
      {registrar ? (
        <>
          <VisitFlow
            patient={patient}
            visits={visits}
            roster={roster}
            onMoreRoster={onMoreRoster}
            services={services}
            operations={operations}
          />
          <PatientAppointments
            patient={patient}
            scope={sessionScope}
            operations={operations}
          />
          <IdentityPanel
            patient={patient}
            scope={sessionScope}
            operations={operations}
            onPatient={onPatient}
          />
        </>
      ) : !chart ? (
        <p className="empty">Loading authorized chart…</p>
      ) : (
        <>
          <nav className="tabs" aria-label="Patient sections">
            {[
              "Overview",
              "Structured chart",
              "Orders and results",
              "Prescriptions",
              "Documentation",
              "Follow-up",
            ].map((value) => (
              <button
                key={value}
                className={tab === value ? "active" : ""}
                disabled={operations.busy || operations.uncertain}
                onClick={() => setTab(value)}
              >
                {value}
              </button>
            ))}
          </nav>
          {sorted.length > 1 ? (
            <label className="visit-picker">
              Care visit
              <select
                value={visit?.id || ""}
                disabled={operations.busy || operations.uncertain}
                onChange={(e) => {
                  onVisit?.(e.target.value);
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
          {onMoreVisits ? (
            <button
              className="quiet"
              disabled={operations.busy || operations.uncertain}
              onClick={onMoreVisits}
            >
              Load earlier visits
            </button>
          ) : null}
          {chart.identity?.related_records.length ? (
            <p className="allergy-summary" role="status">
              {chart.identity.related_records
                .map((r) =>
                  r.status === "duplicate"
                    ? `Record ${r.mrn} is confirmed as the same person: its structured facts are shown here, marked with that record.`
                    : `Record ${r.mrn} may be the same person (under review): facts recorded there, including allergies, do not appear here.`,
                )
                .join(" ")}
            </p>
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
                    <dt>Arrival</dt>
                    <dd>
                      {(visit.arrival_mode || "walk_in").replaceAll("_", " ")}
                    </dd>
                  </dl>
                  <TriageSummary
                    triage={chart.triage || []}
                    visit={visit}
                    canRecord={member.privileges.includes("triage.record")}
                    operations={operations}
                  />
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
              {tab === "Prescriptions" ? (
                <PrescriptionsPanel
                  key={`${visit.id}:${chart.freshness.chart_revision}`}
                  chart={chart}
                  visit={visit}
                  patient={patient}
                  member={member}
                  ownsVisit={!!scope}
                  operations={operations}
                />
              ) : null}
              {tab === "Orders and results" ? (
                <OrdersPanel
                  chart={chart}
                  visit={visit}
                  patient={patient}
                  member={member}
                  ownsVisit={!!scope}
                  services={services}
                  operations={operations}
                />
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
              (tab === "Overview" || tab === "Documentation") ? (
                <Documentation
                  key={`${encounter.id}:${member.id}`}
                  patient={patient}
                  encounter={encounter}
                  draft={draft}
                  signed={chart.signed_notes}
                  operations={operations}
                  onFollowup={() => setTab("Follow-up")}
                  canAuthor={encounter.author_id === member.id}
                  authorLabel={
                    roster.find((r) => r.id === encounter.author_id)
                      ?.display_name
                  }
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
                      onMoreRoster={onMoreRoster}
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
