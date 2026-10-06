"use client";
import { useCallback, useEffect, useState } from "react";
import { request } from "@/lib/api";
import type {
  Appointment,
  AvailableService,
  ClinicSession,
  Page,
} from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
import type { PatientSummary } from "@/features/frontdoor/types";
import { sessionLabel } from "./patient-appointments";

interface SessionPage extends Page<ClinicSession> {
  freshness?: { read_at: string };
}

/** Clinic sessions and who is booked into them. Capacity is decided by the server on booking. */
export function SessionBoard({
  scope,
  services,
  operations,
  onOpen,
}: {
  scope: string;
  services: AvailableService[];
  operations: OperationRunner;
  onOpen: (patient: PatientSummary) => void;
}) {
  const [page, setPage] = useState<SessionPage>({
      items: [],
      next_cursor: null,
    }),
    [error, setError] = useState(""),
    [booked, setBooked] = useState<{ id: string; items: Appointment[] } | null>(
      null,
    );
  const show = useCallback((value: SessionPage) => {
    setPage(value);
    setError("");
  }, []);
  const fail = useCallback((failure: unknown) => {
    setPage({ items: [], next_cursor: null });
    setBooked(null);
    setError(
      failure instanceof Error ? failure.message : "Sessions unavailable.",
    );
  }, []);
  const load = () =>
    request<SessionPage>("/api/facilityos/sessions", scope).then(show, fail);
  useEffect(() => {
    const controller = new AbortController();
    request<SessionPage>("/api/facilityos/sessions", scope, {
      signal: controller.signal,
    }).then(show, (failure) => {
      if (!controller.signal.aborted) fail(failure);
    });
    return () => controller.abort();
  }, [scope, show, fail]);
  const busy = operations.busy || operations.uncertain;
  const list = (id: string) =>
    request<Page<Appointment>>(
      `/api/facilityos/sessions/${id}/appointments`,
      scope,
    ).then(
      (result) => setBooked({ id, items: result.items }),
      (failure) => setError(failure.message),
    );
  return (
    <section className="detail work-view" aria-label="Clinic sessions">
      <div className="chart-section-heading">
        <h1>Appointments</h1>
        <button className="secondary" disabled={busy} onClick={load}>
          Refresh sessions
        </button>
      </div>
      <p>
        Book a patient from their record. Places left are as read
        {page.freshness
          ? ` at ${new Date(page.freshness.read_at).toLocaleTimeString()}`
          : ""}
        ; the server confirms the place when you book.
      </p>
      {error ? (
        <p className="error-text" role="alert">
          {error}
        </p>
      ) : null}
      {!page.items.length ? <p className="empty">No clinic sessions.</p> : null}
      {page.items.map((session) => (
        <article className="task-item" key={session.id}>
          <h3>{sessionLabel(session)}</h3>
          <p>
            Until {new Date(session.ends_at).toLocaleTimeString()} ·{" "}
            {session.status}
            {session.note ? ` · ${session.note}` : ""}
          </p>
          <div className="actions">
            <button
              className="secondary"
              disabled={busy}
              onClick={() => list(session.id)}
            >
              Show booked patients
            </button>
            {session.status === "open" ? (
              <button
                className="quiet"
                disabled={busy}
                onClick={async () => {
                  const result = await operations.execute(
                    `sessions/${session.id}`,
                    {
                      capacity: session.capacity,
                      status: "closed",
                      note: session.note,
                    },
                    session.version,
                    "PATCH",
                  );
                  if (result) await load();
                }}
              >
                Close session
              </button>
            ) : null}
          </div>
          {booked?.id === session.id ? (
            booked.items.length ? (
              <ul>
                {booked.items.map((a) => (
                  <li key={a.id}>
                    {a.patient.display_name} · {a.patient.mrn} ·{" "}
                    {a.status.replaceAll("_", " ")}{" "}
                    <button className="quiet" onClick={() => onOpen(a.patient)}>
                      Open record
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty">Nobody is booked.</p>
            )
          ) : null}
        </article>
      ))}
      <form
        className="form-column section-rule"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = new FormData(form);
          const result = await operations.execute("sessions", {
            service: String(data.get("service")),
            starts_at: new Date(String(data.get("starts_at"))).toISOString(),
            ends_at: new Date(String(data.get("ends_at"))).toISOString(),
            capacity: Number(data.get("capacity")),
            note: String(data.get("note") || ""),
          });
          if (result) {
            form.reset();
            await load();
          }
        }}
      >
        <h2>Add clinic session</h2>
        <label>
          Service
          <select name="service" required>
            {services.map((s) => (
              <option key={s.code} value={s.code}>
                {s.display_name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Starts
          <input name="starts_at" type="datetime-local" required />
        </label>
        <label>
          Ends
          <input name="ends_at" type="datetime-local" required />
        </label>
        <label>
          Places
          <input name="capacity" type="number" min={1} max={500} required />
        </label>
        <label>
          Note, if any
          <input name="note" maxLength={2000} />
        </label>
        <button className="primary" disabled={busy || !services.length}>
          Add session
        </button>
      </form>
    </section>
  );
}
