"use client";
import { useCallback, useEffect, useState } from "react";
import { request } from "@/lib/api";
import type { AvailableService, Membership, Page } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
import { AcuityLabel, TriageForm } from "./triage";
import { arrivals, type PatientSummary, type QueueItem } from "./types";

function waited(from: string, now: number) {
  const minutes = Math.max(
    0,
    Math.floor((now - new Date(from).getTime()) / 60000),
  );
  return minutes < 60
    ? `${minutes} min`
    : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

function CloseForm({
  item,
  operations,
  onDone,
}: {
  item: QueueItem;
  operations: OperationRunner;
  onDone: () => void;
}) {
  const [outcome, setOutcome] = useState("left_unseen"),
    [reason, setReason] = useState("");
  return (
    <form
      className="chart-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const result = await operations.execute(
          `visits/${item.visit.id}/close`,
          { outcome, reason },
          item.visit.version,
        );
        if (result) onDone();
      }}
    >
      <h3>Close without a clinician</h3>
      <label>
        Outcome
        <select value={outcome} onChange={(e) => setOutcome(e.target.value)}>
          <option value="left_unseen">Left before being seen</option>
          <option value="cancelled">Registered in error or cancelled</option>
        </select>
      </label>
      <label>
        Reason
        <textarea
          required
          maxLength={2000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <button
        className="secondary"
        disabled={operations.busy || operations.uncertain}
      >
        Record outcome
      </button>
    </form>
  );
}

function RouteForm({
  item,
  services,
  operations,
  onDone,
}: {
  item: QueueItem;
  services: AvailableService[];
  operations: OperationRunner;
  onDone: () => void;
}) {
  const [service, setService] = useState(""),
    [reason, setReason] = useState(""),
    [override, setOverride] = useState("");
  return (
    <form
      className="chart-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const result = await operations.execute(
          `visits/${item.visit.id}/route`,
          { to_service: service, reason, capacity_override: override },
          item.visit.version,
        );
        if (result) onDone();
      }}
    >
      <h3>Send to another service</h3>
      <p>The triage category and arrival time go with the patient.</p>
      <label>
        Service
        <select
          required
          value={service}
          onChange={(e) => setService(e.target.value)}
        >
          <option value="">Choose a service</option>
          {services
            .filter((s) => s.code !== item.visit.service)
            .map((s) => (
              <option key={s.code} value={s.code}>
                {s.display_name}
              </option>
            ))}
        </select>
      </label>
      <label>
        Reason
        <input
          required
          maxLength={2000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <label>
        Reason to add to a full queue, only if the service is full
        <input
          maxLength={2000}
          value={override}
          onChange={(e) => setOverride(e.target.value)}
        />
      </label>
      <button
        className="secondary"
        disabled={operations.busy || operations.uncertain}
      >
        Send patient
      </button>
    </form>
  );
}

/** Waiting arrivals from the server's durable order; nothing here is a cached queue. */
export function QueueBoard({
  scope,
  member,
  operations,
  onOpen,
  services = [],
}: {
  services?: AvailableService[];
  scope: string;
  member: Membership;
  operations: OperationRunner;
  onOpen: (patient: PatientSummary) => void;
}) {
  const [items, setItems] = useState<QueueItem[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [error, setError] = useState(""),
    [loaded, setLoaded] = useState<number | null>(null),
    [action, setAction] = useState<{ id: string; kind: string } | null>(null);
  const registrar = member.role === "registrar";
  const can = (privilege: string) => member.privileges.includes(privilege);
  const show = useCallback((page: Page<QueueItem>) => {
    setItems(page.items);
    setCursor(page.next_cursor);
    setLoaded(Date.now());
    setError("");
  }, []);
  // Never keep showing a queue the member may no longer be allowed to see.
  const fail = useCallback((failure: unknown) => {
    setItems([]);
    setCursor(null);
    setError(failure instanceof Error ? failure.message : "Queue unavailable.");
  }, []);
  const load = () =>
    request<Page<QueueItem>>("/api/facilityos/queue", scope).then(show, fail);
  useEffect(() => {
    const controller = new AbortController();
    request<Page<QueueItem>>("/api/facilityos/queue", scope, {
      signal: controller.signal,
    }).then(show, (failure) => {
      if (!controller.signal.aborted) fail(failure);
    });
    return () => controller.abort();
  }, [scope, show, fail]);
  const busy = operations.busy || operations.uncertain;
  const done = () => {
    setAction(null);
    return load();
  };
  const groups: [string, QueueItem[]][] = [
    ["Awaiting triage", items.filter((i) => !i.visit.acuity)],
    ["Triaged, awaiting a clinician", items.filter((i) => i.visit.acuity)],
  ];
  return (
    <section className="detail work-view" aria-label="Waiting patients">
      <div className="chart-section-heading">
        <h1>Waiting patients</h1>
        <button className="secondary" disabled={busy} onClick={() => load()}>
          Refresh queue
        </button>
      </div>
      <p>
        {registrar ? "All services" : `Service: ${member.service}`}
        {loaded ? ` · read ${new Date(loaded).toLocaleTimeString()}` : ""}.
        Ordered by triage category, then arrival time.
      </p>
      {error ? (
        <p className="error-text" role="alert">
          {error}
        </p>
      ) : null}
      {groups.map(([title, rows]) => (
        <section key={title} className="section-rule">
          <h2>
            {title} ({rows.length}
            {cursor ? "+" : ""})
          </h2>
          {!rows.length ? <p className="empty">No patients.</p> : null}
          {rows.map((item) => (
            <article className="task-item queue-item" key={item.visit.id}>
              <h3>
                <AcuityLabel visit={item.visit} /> {item.patient.display_name}
              </h3>
              <p>
                {item.patient.mrn} ·{" "}
                {arrivals[item.visit.arrival_mode || "walk_in"]} ·{" "}
                {item.visit.service} · waiting{" "}
                {waited(item.visit.registered_at, loaded || Date.now())}
              </p>
              <p className="preserve">
                {item.triage?.chief_complaint || item.visit.reason}
              </p>
              {item.patient.identity_certainty !== "document_verified" ? (
                <small className="chart-warning">
                  Identity{" "}
                  {item.patient.identity_certainty.replaceAll("_", " ")}
                </small>
              ) : null}
              <div className="actions">
                {can("triage.record") ? (
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      setAction({ id: item.visit.id, kind: "triage" })
                    }
                  >
                    {item.triage ? "Reassess triage" : "Triage"}
                  </button>
                ) : null}
                {can("visit.claim") ? (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={async () => {
                      const result = await operations.execute(
                        `visits/${item.visit.id}/claim`,
                        {},
                        item.visit.version,
                      );
                      if (result) {
                        await done();
                        onOpen(item.patient);
                      }
                    }}
                  >
                    Take responsibility
                  </button>
                ) : null}
                {registrar || member.role === "nurse" ? (
                  <button
                    className="quiet"
                    disabled={busy}
                    onClick={() => onOpen(item.patient)}
                  >
                    Open record
                  </button>
                ) : null}
                {registrar || can("visit.close") ? (
                  <button
                    className="quiet"
                    disabled={busy}
                    onClick={() =>
                      setAction({ id: item.visit.id, kind: "close" })
                    }
                  >
                    Left or cancelled
                  </button>
                ) : null}
                {(registrar || can("visit.route")) && services.length > 1 ? (
                  <button
                    className="quiet"
                    disabled={busy}
                    onClick={() =>
                      setAction({ id: item.visit.id, kind: "route" })
                    }
                  >
                    Send to another service
                  </button>
                ) : null}
              </div>
              {action?.id === item.visit.id && action.kind === "triage" ? (
                <TriageForm
                  visit={item.visit}
                  previous={item.triage}
                  operations={operations}
                  onDone={done}
                />
              ) : null}
              {action?.id === item.visit.id && action.kind === "close" ? (
                <CloseForm item={item} operations={operations} onDone={done} />
              ) : null}
              {action?.id === item.visit.id && action.kind === "route" ? (
                <RouteForm
                  item={item}
                  services={services}
                  operations={operations}
                  onDone={done}
                />
              ) : null}
            </article>
          ))}
        </section>
      ))}
      {cursor ? (
        <button
          className="secondary"
          disabled={busy}
          onClick={() =>
            request<Page<QueueItem>>(
              `/api/facilityos/queue?after=${encodeURIComponent(cursor)}`,
              scope,
            )
              .then((page) => {
                setItems((current) => [...current, ...page.items]);
                setCursor(page.next_cursor);
              })
              .catch((e) => setError(e.message))
          }
        >
          Load more waiting patients
        </button>
      ) : null}
    </section>
  );
}
