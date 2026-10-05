"use client";
import { useEffect, useState, useCallback } from "react";
import { request } from "@/lib/api";
import type {
  AvailableService,
  Chart,
  Handoff,
  Identity,
  Page,
  Patient,
  Task,
  Visit,
  Workforce,
} from "@/lib/types";
import { PatientList } from "@/features/patients/patient-list";
import { PatientDetail } from "@/features/patients/patient-detail";
import { Registration } from "@/features/patients/registration";
import { TaskItem } from "@/features/care/follow-up";
import { useOperation } from "./use-operation";
import { CoverageList } from "@/features/administration/coverage";
import type { Coverage } from "@/features/administration/types";
import { loadWorkspace } from "./data";

export function Workspace({
  identity,
  onLogout,
  onDemoChange,
  demoActor,
}: {
  identity: Identity;
  onLogout: () => void;
  onDemoChange?: (actor: string) => void;
  demoActor: string;
}) {
  const member = identity.context!.membership;
  const [services, setServices] = useState<AvailableService[]>([]);
  const [coverage, setCoverage] = useState<Page<Coverage>>({
    items: [],
    next_cursor: null,
  });
  const [patients, setPatients] = useState<Patient[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [selected, setSelected] = useState<string | null>(null),
    [search, setSearch] = useState("");
  const [chart, setChart] = useState<Chart | null>(null),
    [visits, setVisits] = useState<Visit[]>([]),
    [roster, setRoster] = useState<Workforce[]>([]),
    [view, setView] = useState("Patients"),
    [register, setRegister] = useState(false),
    [error, setError] = useState("");
  const [work, setWork] = useState<{
    items: Task[];
    handoffs: Handoff[];
    next_cursor: string | null;
  }>({ items: [], handoffs: [], next_cursor: null });
  const apply = useCallback(
    (data: Awaited<ReturnType<typeof loadWorkspace>>) => {
      setCoverage(data.coverage);
      setPatients(data.page.items);
      setCursor(data.page.next_cursor);
      setRoster(data.staff.items);
      setServices(data.staff.services ?? []);
      setWork(data.work);
      setVisits(data.visits.items);
      setChart(data.chart);
      if (!data.page.items.some((patient) => patient.id === selected))
        setSelected(data.page.items[0]?.id ?? null);
    },
    [selected],
  );
  const clear = useCallback(() => {
    setCoverage({ items: [], next_cursor: null });
    setPatients([]);
    setChart(null);
    setVisits([]);
    setRoster([]);
    setServices([]);
    setWork({ items: [], handoffs: [], next_cursor: null });
  }, []);
  const load = useCallback(async () => {
    try {
      apply(await loadWorkspace(identity, selected));
    } catch (error) {
      clear();
      throw error;
    }
  }, [identity, selected, apply, clear]);
  const operations = useOperation(identity.scope, load);
  useEffect(() => {
    const controller = new AbortController();
    loadWorkspace(identity, selected, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          apply(data);
          setError("");
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          clear();
          setError(e.message);
        }
      });
    return () => controller.abort();
  }, [identity, selected, apply, clear]);
  const patient = patients.find((p) => p.id === selected);
  const busy = operations.busy || operations.uncertain;
  return (
    <div className="app-shell">
      <header className="topbar">
        <strong className="brand">MedAPP FacilityOS</strong>
        <span className="facility-name">{identity.context!.label}</span>
        <div className="session-controls">
          {identity.demo && onDemoChange ? (
            <select
              aria-label="Demonstration role"
              value={demoActor}
              disabled={busy}
              onChange={(e) => onDemoChange(e.target.value)}
            >
              <option value="clinician">Clinician</option>
              <option value="registrar">Registrar</option>
              <option value="nurse">Nurse</option>
              <option value="cover">Receiving clinician</option>
              <option value="administrator">Administrator</option>
              <option value="credential_reviewer">Credential reviewer</option>
            </select>
          ) : (
            <span>{member.role}</span>
          )}
          <button className="quiet" onClick={onLogout} disabled={busy}>
            Sign out
          </button>
        </div>
      </header>
      <div className="workspace-body">
        <nav className="sidebar" aria-label="Workspace navigation">
          {[
            "Patients",
            ...(member.privileges.includes("work.read") ? ["My work"] : []),
          ].map((v) => (
            <button
              key={v}
              className={view === v ? "selected" : ""}
              onClick={() => {
                setView(v);
                setRegister(false);
              }}
            >
              {v}
            </button>
          ))}
        </nav>
        {view === "Patients" ? (
          <>
            <PatientList
              patients={patients}
              selected={selected}
              search={search}
              onSearch={setSearch}
              onSelect={(id) => {
                if (!busy) {
                  setSelected(id);
                  setRegister(false);
                }
              }}
              canRegister={member.role === "registrar"}
              onRegister={() => setRegister(true)}
              more={!!cursor}
              busy={busy}
              onMore={async () => {
                const page = await request<Page<Patient>>(
                  `/api/facilityos/patients?after=${cursor}`,
                  identity.scope,
                );
                setPatients((current) => [...current, ...page.items]);
                setCursor(page.next_cursor);
              }}
            />
            {register ? (
              <Registration
                operations={operations}
                onCancel={() => setRegister(false)}
                onCreated={(p) => {
                  setPatients((current) => [
                    p,
                    ...current.filter((v) => v.id !== p.id),
                  ]);
                  setSelected(p.id);
                  setRegister(false);
                }}
              />
            ) : patient ? (
              <PatientDetail
                sessionScope={identity.scope}
                key={patient.id}
                patient={patient}
                visits={visits.filter((v) => v.patient_id === patient.id)}
                chart={chart?.patient.id === patient.id ? chart : null}
                roster={roster}
                services={services}
                member={member}
                operations={operations}
              />
            ) : (
              <section className="detail">
                <h1>
                  {member.role === "registrar"
                    ? "Facility registry"
                    : "My patients"}
                </h1>
                <p>No patients are available in your current scope.</p>
              </section>
            )}
          </>
        ) : (
          <section className="detail work-view">
            <h1>My work</h1>
            {member.privileges.includes("coverage.read") ? (
              <>
                <CoverageList
                  items={coverage.items}
                  canAccept={member.privileges.includes("coverage.accept")}
                  operations={operations}
                />
                {coverage.next_cursor ? (
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      request<Page<Coverage>>(
                        `/api/facilityos/coverage?after=${coverage.next_cursor}`,
                        identity.scope,
                      )
                        .then((page) =>
                          setCoverage((current) => ({
                            ...page,
                            items: [...current.items, ...page.items],
                          })),
                        )
                        .catch((e) => setError(e.message))
                    }
                  >
                    Load more coverage
                  </button>
                ) : null}
              </>
            ) : null}
            {work.handoffs.map((h) => (
              <article key={h.id} className="task-item">
                <h2>Offered responsibility</h2>
                <p className="preserve">{h.summary}</p>
                <p>Patient reference: {h.patient_id}</p>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    operations.execute(`handoffs/${h.id}/accept`, {}, h.version)
                  }
                >
                  Accept responsibility
                </button>
              </article>
            ))}
            {work.items.map((t) => (
              <TaskItem key={t.id} task={t} operations={operations} owned />
            ))}
            {!work.items.length && !work.handoffs.length ? (
              <p className="empty">No open work assigned to you.</p>
            ) : null}
            {work.next_cursor ? (
              <button
                className="secondary"
                onClick={async () => {
                  const next = await request<typeof work>(
                    `/api/facilityos/my-work?after=${work.next_cursor}`,
                    identity.scope,
                  );
                  setWork((current) => ({
                    ...next,
                    items: [...current.items, ...next.items],
                  }));
                }}
              >
                Load more work
              </button>
            ) : null}
          </section>
        )}
      </div>
      {error || operations.error ? (
        <div className="error-banner" role="alert">
          <p>{operations.error || error}</p>
          {operations.uncertain ? (
            <button
              className="secondary"
              disabled={operations.busy}
              onClick={operations.retry}
            >
              Retry same request
            </button>
          ) : (
            <button
              className="secondary"
              onClick={() => {
                setError("");
                load().catch((e) => setError(e.message));
              }}
            >
              Reload workspace
            </button>
          )}
        </div>
      ) : null}
      {identity.demo ? (
        <footer>Synthetic demonstration · No patient data</footer>
      ) : null}
    </div>
  );
}
