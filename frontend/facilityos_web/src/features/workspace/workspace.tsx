"use client";
import { useEffect, useState, useCallback } from "react";
import { query, request } from "@/lib/api";
import type {
  AvailableService,
  Chart,
  Escalation,
  Handoff,
  ResultReview,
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
import { QueueBoard } from "@/features/frontdoor/queue";
import { ServiceInbox } from "@/features/care/service-inbox";
import { SessionBoard } from "@/features/scheduling/session-board";
import { NotificationBell } from "@/features/notifications/notification-bell";
import type { PatientSummary } from "@/features/frontdoor/types";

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
    [search, setSearch] = useState(""),
    [found, setFound] = useState<Page<Patient> | null>(null),
    [picked, setPicked] = useState<Patient | null>(null);
  const [chart, setChart] = useState<Chart | null>(null),
    [visits, setVisits] = useState<Visit[]>([]),
    [visitsCursor, setVisitsCursor] = useState<string | null>(null),
    [visitId, setVisitId] = useState<string | null>(null),
    [inbox, setInbox] = useState<
      Page<Escalation> & { readAt: number; timers?: { running: boolean } }
    >({
      items: [],
      next_cursor: null,
      readAt: 0,
    }),
    [reviews, setReviews] = useState<ResultReview[]>([]),
    [roster, setRoster] = useState<Workforce[]>([]),
    [rosterCursor, setRosterCursor] = useState<string | null>(null),
    [view, setView] = useState("Patients"),
    [register, setRegister] = useState(false),
    // The patient section to open first when a work item leads to a record.
    [section, setSection] = useState<string | null>(null),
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
      setRosterCursor(data.staff.next_cursor ?? null);
      setServices(data.staff.services ?? []);
      setWork(data.work);
      setInbox({ ...data.inbox, readAt: Date.now() });
      setReviews(data.reviews.items);
      setVisits(data.visits.items);
      setVisitsCursor(data.visits.next_cursor);
      setChart(data.chart);
      // A registrar may select any registry record, including one found by search.
      if (
        member.role !== "registrar" &&
        !data.page.items.some((patient) => patient.id === selected)
      )
        setSelected(data.page.items[0]?.id ?? null);
      else if (!selected) setSelected(data.page.items[0]?.id ?? null);
    },
    [selected, member.role],
  );
  const clear = useCallback(() => {
    setCoverage({ items: [], next_cursor: null });
    setPatients([]);
    setFound(null);
    setChart(null);
    setVisits([]);
    setVisitsCursor(null);
    setInbox({ items: [], next_cursor: null, readAt: 0 });
    setReviews([]);
    setRoster([]);
    setRosterCursor(null);
    setServices([]);
    setWork({ items: [], handoffs: [], next_cursor: null });
  }, []);
  const load = useCallback(async () => {
    try {
      apply(await loadWorkspace(identity, selected, undefined, visitId));
    } catch (error) {
      clear();
      throw error;
    }
  }, [identity, selected, visitId, apply, clear]);
  const operations = useOperation(identity.scope, load);
  useEffect(() => {
    const controller = new AbortController();
    loadWorkspace(identity, selected, controller.signal, visitId)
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
  }, [identity, selected, visitId, apply, clear]);
  // A registry record opened from search or the queue may lie beyond the loaded page.
  // Clinical roles only ever see a patient their authorized directory or chart returned.
  const patient =
    patients.find((p) => p.id === selected) ||
    (member.role === "registrar" && picked?.id === selected
      ? picked
      : undefined);
  const busy = operations.busy || operations.uncertain;
  const queue =
    member.role === "registrar" || member.privileges.includes("queue.read");
  const find = (after?: string | null) =>
    query<Page<Patient>>("patients/search", identity.scope, {
      query: search.trim(),
      after: after || null,
    })
      .then((page) => {
        setFound((current) =>
          after && current
            ? { ...page, items: [...current.items, ...page.items] }
            : page,
        );
        setError("");
      })
      .catch((e) => setError(e.message));
  const open = (record: PatientSummary | Patient, section?: string) => {
    setSection(section ?? null);
    setFound(null);
    setSearch("");
    setPicked(record as Patient);
    setVisitId(null);
    setSelected(record.id);
    setRegister(false);
    setView("Patients");
  };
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
              <option value="lab_technician">Laboratory</option>
            </select>
          ) : (
            <span>{member.role}</span>
          )}
          <NotificationBell scope={identity.scope} />
          <button className="quiet" onClick={onLogout} disabled={busy}>
            Sign out
          </button>
        </div>
      </header>
      <div className="workspace-body">
        <nav className="sidebar" aria-label="Workspace navigation">
          {[
            "Patients",
            ...(queue ? ["Queue"] : []),
            ...(member.role === "registrar" ? ["Appointments"] : []),
            ...(member.privileges.includes("work.read") ||
            member.privileges.includes("inbox.read")
              ? ["My work"]
              : []),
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
              {v === "My work" && inbox.items.length
                ? ` (${inbox.items.length}${inbox.next_cursor ? "+" : ""} overdue)`
                : ""}
              {v === "My work" && reviews.length
                ? ` (${reviews.length} results)`
                : ""}
            </button>
          ))}
        </nav>
        {view === "Patients" ? (
          <>
            <PatientList
              patients={found ? found.items : patients}
              results={!!found}
              onFind={() => find()}
              onClear={() => {
                setFound(null);
                setSearch("");
              }}
              selected={selected}
              search={search}
              onSearch={setSearch}
              onSelect={(id) => {
                if (!busy) {
                  setSection(null);
                  setPicked(
                    (found?.items || patients).find((p) => p.id === id) || null,
                  );
                  setVisitId(null);
                  setSelected(id);
                  setRegister(false);
                }
              }}
              canRegister={member.role === "registrar"}
              onRegister={() => setRegister(true)}
              more={found ? !!found.next_cursor : !!cursor}
              busy={busy}
              onMore={async () => {
                if (found) return find(found.next_cursor);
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
                scope={identity.scope}
                onExisting={open}
                onCancel={() => setRegister(false)}
                onCreated={(p) => {
                  setPatients((current) => [
                    p,
                    ...current.filter((v) => v.id !== p.id),
                  ]);
                  setVisitId(null);
                  setSelected(p.id);
                  setRegister(false);
                }}
              />
            ) : patient ? (
              <PatientDetail
                sessionScope={identity.scope}
                key={patient.id}
                initialTab={section ?? undefined}
                patient={patient}
                visits={visits.filter((v) => v.patient_id === patient.id)}
                chart={chart?.patient.id === patient.id ? chart : null}
                roster={roster}
                onMoreRoster={
                  rosterCursor
                    ? () =>
                        request<{
                          items: Workforce[];
                          next_cursor: string | null;
                        }>(
                          `/api/facilityos/workforce?after=${rosterCursor}`,
                          identity.scope,
                        )
                          .then((page) => {
                            setRoster((current) => [...current, ...page.items]);
                            setRosterCursor(page.next_cursor);
                          })
                          .catch((e) => setError(e.message))
                    : undefined
                }
                onVisit={setVisitId}
                onPatient={(next) => {
                  setPicked(next);
                  setPatients((current) =>
                    current.map((p) => (p.id === next.id ? next : p)),
                  );
                }}
                onMoreVisits={
                  visitsCursor
                    ? () =>
                        request<Page<Visit>>(
                          `/api/facilityos/patients/${patient.id}/visits?after=${encodeURIComponent(visitsCursor)}`,
                          identity.scope,
                        )
                          .then((page) => {
                            setVisits((current) => [
                              ...current,
                              ...page.items.filter(
                                (v) => !current.some((c) => c.id === v.id),
                              ),
                            ]);
                            setVisitsCursor(page.next_cursor);
                          })
                          .catch((e) => setError(e.message))
                    : undefined
                }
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
        ) : view === "Queue" ? (
          <QueueBoard
            scope={identity.scope}
            member={member}
            operations={operations}
            onOpen={open}
            services={services}
          />
        ) : view === "Appointments" ? (
          <SessionBoard
            scope={identity.scope}
            services={services}
            operations={operations}
            onOpen={open}
          />
        ) : (
          <section className="detail work-view">
            <h1>My work</h1>
            {member.privileges.includes("inbox.read") ? (
              <>
                <ServiceInbox
                  items={inbox.items}
                  readAt={inbox.readAt}
                  canAcknowledge={member.privileges.includes(
                    "escalation.acknowledge",
                  )}
                  canTake={member.privileges.includes("result.take")}
                  timersRunning={inbox.timers?.running ?? true}
                  operations={operations}
                />
                {inbox.next_cursor ? (
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      request<Page<Escalation>>(
                        `/api/facilityos/service-inbox?after=${encodeURIComponent(inbox.next_cursor!)}`,
                        identity.scope,
                      )
                        .then((page) =>
                          setInbox((current) => ({
                            ...current,
                            ...page,
                            items: [...current.items, ...page.items],
                          })),
                        )
                        .catch((e) => setError(e.message))
                    }
                  >
                    Load more overdue work
                  </button>
                ) : null}
              </>
            ) : null}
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
            {reviews.length ? (
              <section className="section-rule" aria-label="Results to review">
                <h2>Results awaiting your review</h2>
                {reviews.map((r) => (
                  <article className="task-item" key={r.id}>
                    <h3>
                      {r.critical ? "Critical · " : ""}
                      {r.test_name}
                    </h3>
                    <p>
                      {r.patient?.display_name} · {r.patient?.mrn} ·{" "}
                      {r.status === "open"
                        ? "not yet acknowledged"
                        : "acknowledged, not yet closed"}
                    </p>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => {
                        // The button names where it goes; open that section.
                        open(r.patient!, "Orders and results");
                        setVisitId(r.visit_id);
                      }}
                    >
                      Open orders and results
                    </button>
                  </article>
                ))}
              </section>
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
              <p className="empty">No open tasks or offers assigned to you.</p>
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
