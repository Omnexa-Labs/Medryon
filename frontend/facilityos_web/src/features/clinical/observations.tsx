import { useState } from "react";
import type { Observation, Visit } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
const concepts: Record<
  string,
  { label: string; unit: string; display: string }
> = {
  temperature: { label: "Temperature", unit: "Cel", display: "°C" },
  heart_rate: { label: "Heart rate", unit: "/min", display: "/min" },
  respiratory_rate: {
    label: "Respiratory rate",
    unit: "/min",
    display: "/min",
  },
  weight: { label: "Weight", unit: "kg", display: "kg" },
  height: { label: "Height", unit: "cm", display: "cm" },
  blood_pressure_systolic: {
    label: "Systolic pressure",
    unit: "mm[Hg]",
    display: "mmHg",
  },
  blood_pressure_diastolic: {
    label: "Diastolic pressure",
    unit: "mm[Hg]",
    display: "mmHg",
  },
  spo2: { label: "Oxygen saturation", unit: "%", display: "%" },
};
export function Observations({
  observations,
  visit,
  canRecord,
  operations,
}: {
  observations: Observation[];
  visit: Visit;
  canRecord: boolean;
  operations: OperationRunner;
}) {
  const [concept, setConcept] = useState("temperature"),
    [value, setValue] = useState("");
  return (
    <section className="section-rule">
      <h2>Observations</h2>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Observation</th>
              <th>Value</th>
              <th>Recorded</th>
            </tr>
          </thead>
          <tbody>
            {observations
              .filter((o) => o.visit_id === visit.id)
              .map((o) => (
                <tr key={o.id}>
                  <td>{concepts[o.concept]?.label || o.concept}</td>
                  <td>
                    {o.value} {concepts[o.concept]?.display || o.unit}
                  </td>
                  <td>{new Date(o.effective_at).toLocaleDateString()}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {!observations.some((o) => o.visit_id === visit.id) ? (
        <p className="empty">No observations recorded.</p>
      ) : null}
      {canRecord && ["registered", "active"].includes(visit.status) ? (
        <form
          className="inline-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const result = await operations.execute(
              `visits/${visit.id}/observations`,
              {
                concept,
                value,
                unit: concepts[concept].unit,
                effective_at: new Date().toISOString(),
              },
              visit.version,
            );
            if (result) setValue("");
          }}
        >
          <label>
            Observation
            <select
              value={concept}
              onChange={(e) => setConcept(e.target.value)}
            >
              {Object.entries(concepts).map(([id, c]) => (
                <option key={id} value={id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Value ({concepts[concept].display})
            <input
              type="number"
              step="any"
              required
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
          <button
            className="secondary"
            disabled={operations.busy || operations.uncertain}
          >
            Record observation
          </button>
        </form>
      ) : null}
    </section>
  );
}
