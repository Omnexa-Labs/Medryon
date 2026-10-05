import { useState } from "react";
import type { AvailableService, Patient, Visit, Workforce } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
export function VisitFlow({
  patient,
  visits,
  roster,
  services,
  operations,
}: {
  patient: Patient;
  visits: Visit[];
  roster: Workforce[];
  services: AvailableService[];
  operations: OperationRunner;
}) {
  const [reason, setReason] = useState(""),
    [receiver, setReceiver] = useState(""),
    [service, setService] = useState("");
  const visit = [...visits].sort((a, b) =>
    b.registered_at.localeCompare(a.registered_at),
  )[0];
  return (
    <section>
      <h2>Visit registration</h2>
      <form
        className="form-column"
        onSubmit={async (e) => {
          e.preventDefault();
          const result = await operations.execute("visits", {
            patient_id: patient.id,
            service: service || services[0]?.code,
            reason,
          });
          if (result) setReason("");
        }}
      >
        <label>
          Service
          <select
            required
            value={service || services[0]?.code || ""}
            onChange={(e) => setService(e.target.value)}
          >
            {!services.length ? (
              <option value="">No active service available</option>
            ) : null}
            {services.map((s) => (
              <option key={s.code} value={s.code}>
                {s.display_name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Reason for visit
          <textarea
            required
            maxLength={2000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <button
          className="primary"
          disabled={operations.busy || operations.uncertain || !services.length}
        >
          Register new visit
        </button>
      </form>
      {visit ? (
        <section className="section-rule">
          <h2>Current visit</h2>
          <p>{visit.reason}</p>
          <p>Visit status: {visit.status}</p>
          {visit.status === "registered" ? (
            <form
              className="form-column"
              onSubmit={async (e) => {
                e.preventDefault();
                await operations.execute(
                  `visits/${visit.id}/assign`,
                  { receiver_id: receiver },
                  visit.version,
                );
              }}
            >
              <label>
                Assign clinician
                <select
                  required
                  value={receiver}
                  onChange={(e) => setReceiver(e.target.value)}
                >
                  <option value="">Choose an eligible clinician</option>
                  {roster
                    .filter(
                      (r) =>
                        r.role === "clinician" &&
                        r.service === visit.service &&
                        r.privileges.includes("encounter.start"),
                    )
                    .map((r) => (
                      <option value={r.id} key={r.id}>
                        {r.display_name ||
                          `Clinician ${r.practitioner_id.slice(0, 8)}`}
                      </option>
                    ))}
                </select>
              </label>
              <button
                className="primary"
                disabled={operations.busy || operations.uncertain}
              >
                Assign responsibility
              </button>
            </form>
          ) : null}
        </section>
      ) : null}
    </section>
  );
}
