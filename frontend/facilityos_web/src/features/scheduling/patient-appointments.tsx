"use client";
import { useCallback, useEffect, useState } from "react";
import { request } from "@/lib/api";
import type { Appointment, ClinicSession, Page, Patient } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";

export function sessionLabel(session: ClinicSession) {
  const left = session.remaining ?? session.capacity - session.booked;
  return `${session.service} · ${new Date(session.starts_at).toLocaleString()} · ${left} of ${session.capacity} places left`;
}
interface Loaded {
  sessions: ClinicSession[];
  appointments: Appointment[];
}

/** A patient's appointments: booking takes a place in a session; check-in creates the visit. */
export function PatientAppointments({
  patient,
  scope,
  operations,
}: {
  patient: Patient;
  scope: string;
  operations: OperationRunner;
}) {
  const [data, setData] = useState<Loaded | null>(null),
    [error, setError] = useState(""),
    [session, setSession] = useState(""),
    [reason, setReason] = useState(""),
    [action, setAction] = useState<{ id: string; kind: string } | null>(null),
    [note, setNote] = useState(""),
    [target, setTarget] = useState("");
  const show = useCallback((value: Loaded) => {
    setData(value);
    setError("");
  }, []);
  const fail = useCallback((failure: unknown) => {
    setData(null);
    setError(
      failure instanceof Error ? failure.message : "Appointments unavailable.",
    );
  }, []);
  const read = useCallback(
    async (signal?: AbortSignal): Promise<Loaded> => {
      const [sessions, appointments] = await Promise.all([
        request<Page<ClinicSession>>("/api/facilityos/sessions", scope, {
          signal,
        }),
        request<Page<Appointment>>(
          `/api/facilityos/patients/${patient.id}/appointments`,
          scope,
          { signal },
        ),
      ]);
      return { sessions: sessions.items, appointments: appointments.items };
    },
    [patient.id, scope],
  );
  const load = () => read().then(show, fail);
  useEffect(() => {
    const controller = new AbortController();
    read(controller.signal).then(show, (failure) => {
      if (!controller.signal.aborted) fail(failure);
    });
    return () => controller.abort();
  }, [read, show, fail]);
  const busy = operations.busy || operations.uncertain;
  const open = (data?.sessions || []).filter(
    (s) => s.status === "open" && new Date(s.ends_at) > new Date(),
  );
  const run = async (path: string, body: unknown, version?: number) => {
    const result = await operations.execute(path, body, version);
    if (result) {
      setAction(null);
      setNote("");
      await load();
    }
    return result;
  };
  return (
    <section className="section-rule" aria-label="Appointments">
      <h2>Appointments</h2>
      {error ? (
        <p className="error-text" role="alert">
          {error}
        </p>
      ) : null}
      {(data?.appointments || []).map((a) => (
        <article className="task-item" key={a.id}>
          <h3>
            {new Date(a.session.starts_at).toLocaleString()} · {a.service}
          </h3>
          <p>
            {a.reason} · {a.status.replaceAll("_", " ")}
            {a.ended_reason ? `: ${a.ended_reason}` : ""}
          </p>
          {a.status === "booked" ? (
            <div className="actions">
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  run(`appointments/${a.id}/check-in`, {}, a.version)
                }
              >
                Check in
              </button>
              {["reschedule", "cancel", "no-show"].map((kind) => (
                <button
                  key={kind}
                  className="quiet"
                  disabled={busy}
                  onClick={() => {
                    setAction({ id: a.id, kind });
                    setNote("");
                    setTarget("");
                  }}
                >
                  {kind === "reschedule"
                    ? "Move"
                    : kind === "cancel"
                      ? "Cancel"
                      : "Did not attend"}
                </button>
              ))}
            </div>
          ) : null}
          {action?.id === a.id ? (
            <form
              className="form-column"
              onSubmit={(e) => {
                e.preventDefault();
                void run(
                  `appointments/${a.id}/${action.kind}`,
                  action.kind === "reschedule"
                    ? { session_id: target, reason: note }
                    : { reason: note },
                  a.version,
                );
              }}
            >
              {action.kind === "reschedule" ? (
                <label>
                  New session
                  <select
                    required
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                  >
                    <option value="">Choose a session</option>
                    {open
                      .filter((s) => s.id !== a.session_id)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {sessionLabel(s)}
                        </option>
                      ))}
                  </select>
                </label>
              ) : null}
              <label>
                Reason
                <input
                  required
                  maxLength={2000}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              <button className="secondary" disabled={busy}>
                Confirm
              </button>
            </form>
          ) : null}
        </article>
      ))}
      {data && !data.appointments.length ? (
        <p className="empty">No appointments.</p>
      ) : null}
      <form
        className="form-column"
        onSubmit={async (e) => {
          e.preventDefault();
          const result = await run("appointments", {
            patient_id: patient.id,
            session_id: session,
            reason,
          });
          if (result) {
            setReason("");
            setSession("");
          }
        }}
      >
        <label>
          Clinic session
          <select
            required
            value={session}
            onChange={(e) => setSession(e.target.value)}
          >
            <option value="">
              {open.length ? "Choose a session" : "No open session"}
            </option>
            {open.map((s) => (
              <option key={s.id} value={s.id}>
                {sessionLabel(s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Reason for appointment
          <input
            required
            maxLength={2000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <button
          className="secondary"
          disabled={busy || patient.record_status === "duplicate"}
        >
          Book appointment
        </button>
      </form>
    </section>
  );
}
