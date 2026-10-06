import type { OperationRunner } from "@/features/workspace/use-operation";
import type { Configuration, Staff } from "./types";
const value = (data: FormData, key: string) => String(data.get(key) ?? "");
const waitingClasses = [
  ["emergency", "Emergency"],
  ["very_urgent", "Very urgent"],
  ["urgent", "Urgent"],
  ["routine", "Routine"],
  ["untriaged", "Not yet triaged"],
];
const whole = (data: FormData, key: string) =>
  data.get(key) ? Number(data.get(key)) : null;
const limits = (data: FormData) =>
  Object.fromEntries(
    waitingClasses
      .map(([name]) => [name, Number(data.get(`limit_${name}`))])
      .filter(([, minutes]) => minutes),
  );
export function ConfigurationForms({
  data,
  operations,
  staff = [],
}: {
  data: Configuration;
  operations: OperationRunner;
  staff?: Staff[];
}) {
  const busy = operations.busy || operations.uncertain;
  const facility = data.facility;
  return (
    <section className="admin-grid">
      <form
        className="form-column admin-card"
        key={facility.version}
        onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          await operations.execute(
            `administration/facilities/${facility.id}`,
            Object.fromEntries(form),
            facility.version,
            "PATCH",
          );
        }}
      >
        <h2>Facility details</h2>
        <label>
          Facility name
          <input
            name="display_name"
            required
            maxLength={160}
            defaultValue={facility.display_name}
          />
        </label>
        <label>
          Organization name
          <input
            name="organization_name"
            required
            maxLength={160}
            defaultValue={facility.organization_name}
          />
        </label>
        <label>
          Country code
          <input
            name="country"
            required
            pattern="[A-Z]{2}"
            maxLength={2}
            defaultValue={facility.country}
          />
        </label>
        <label>
          Time zone
          <input name="timezone" required defaultValue={facility.timezone} />
        </label>
        <label>
          Registration reference
          <input
            name="registration_reference"
            required
            maxLength={160}
            defaultValue={facility.registration_reference}
          />
        </label>
        <button className="primary" disabled={busy}>
          Save facility
        </button>
      </form>
      <section className="admin-card">
        <h2>Units and locations</h2>
        {data.units.map((unit) => (
          <form
            className="form-column section-rule"
            key={`${unit.id}:${unit.version}`}
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              void operations.execute(
                `administration/units/${unit.id}`,
                {
                  display_name: value(form, "display_name"),
                  active: form.has("active"),
                },
                unit.version,
                "PATCH",
              );
            }}
          >
            <small>{unit.code}</small>
            <label>
              Unit name
              <input
                name="display_name"
                required
                defaultValue={unit.display_name}
              />
            </label>
            <label className="check">
              <input
                name="active"
                type="checkbox"
                defaultChecked={unit.active}
              />
              Active unit
            </label>
            <button className="secondary" disabled={busy}>
              Update unit
            </button>
          </form>
        ))}
        <form
          className="form-column section-rule"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            if (
              await operations.execute(
                "administration/units",
                Object.fromEntries(new FormData(form)),
              )
            )
              form.reset();
          }}
        >
          <h3>Add unit</h3>
          <label>
            Unit code
            <input name="code" required pattern="[a-z][a-z0-9_-]{0,63}" />
          </label>
          <label>
            Unit name
            <input name="display_name" required maxLength={160} />
          </label>
          <button className="primary" disabled={busy}>
            Add unit
          </button>
        </form>
      </section>
      <section className="admin-card">
        <h2>Services</h2>
        {data.services.map((service) => (
          <form
            className="form-column section-rule"
            key={`${service.id}:${service.version}`}
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              void operations.execute(
                `administration/services/${service.id}`,
                {
                  display_name: value(form, "display_name"),
                  unit_id: value(form, "unit_id"),
                  active: form.has("active"),
                  waiting_limits: limits(form),
                  queue_capacity: whole(form, "queue_capacity"),
                  clinician_capacity: whole(form, "clinician_capacity"),
                  escalation_lead_id: value(form, "escalation_lead_id") || null,
                  escalation_after_minutes: whole(
                    form,
                    "escalation_after_minutes",
                  ),
                  result_limit_minutes: whole(form, "result_limit_minutes"),
                },
                service.version,
                "PATCH",
              );
            }}
          >
            <small>{service.code}</small>
            <label>
              Service name
              <input
                name="display_name"
                required
                defaultValue={service.display_name}
              />
            </label>
            <label>
              Unit
              <select name="unit_id" defaultValue={service.unit_id}>
                {data.units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.display_name}
                  </option>
                ))}
              </select>
            </label>
            <label className="check">
              <input
                name="active"
                type="checkbox"
                defaultChecked={service.active}
              />
              Active service
            </label>
            <fieldset className="chart-fields">
              <legend>
                Approved waiting limit in minutes before escalation. Leave empty
                for none.
              </legend>
              {waitingClasses.map(([name, label]) => (
                <label key={name}>
                  {label}
                  <input
                    name={`limit_${name}`}
                    type="number"
                    min={1}
                    max={1440}
                    step={1}
                    defaultValue={service.waiting_limits?.[name] ?? ""}
                  />
                </label>
              ))}
            </fieldset>
            <fieldset className="chart-fields">
              <legend>
                Capacity and escalation. Leave a field empty for no limit or no
                escalation.
              </legend>
              <label>
                Most patients waiting
                <input
                  name="queue_capacity"
                  type="number"
                  min={1}
                  defaultValue={service.queue_capacity ?? ""}
                />
              </label>
              <label>
                Most active visits per clinician
                <input
                  name="clinician_capacity"
                  type="number"
                  min={1}
                  defaultValue={service.clinician_capacity ?? ""}
                />
              </label>
              <label>
                Service lead for unacknowledged escalations
                <select
                  name="escalation_lead_id"
                  defaultValue={service.escalation_lead_id ?? ""}
                >
                  <option value="">No service lead</option>
                  {staff
                    .filter(
                      (m) =>
                        m.role === "clinician" &&
                        m.service === service.code &&
                        m.active,
                    )
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.display_name || m.subject}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Minutes before an unacknowledged escalation is raised
                <input
                  name="escalation_after_minutes"
                  type="number"
                  min={1}
                  max={1440}
                  defaultValue={service.escalation_after_minutes ?? ""}
                />
              </label>
              <label>
                Minutes a non-critical result may wait for acknowledgement
                <input
                  name="result_limit_minutes"
                  type="number"
                  min={1}
                  max={1440}
                  defaultValue={service.result_limit_minutes ?? ""}
                />
              </label>
            </fieldset>
            <button className="secondary" disabled={busy}>
              Update service
            </button>
          </form>
        ))}
        <form
          className="form-column section-rule"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const data = new FormData(form);
            if (
              await operations.execute("administration/services", {
                code: value(data, "code"),
                display_name: value(data, "display_name"),
                unit_id: value(data, "unit_id"),
                waiting_limits: limits(data),
              })
            )
              form.reset();
          }}
        >
          <h3>Add service</h3>
          <label>
            Service code
            <input name="code" required pattern="[a-z][a-z0-9_-]{0,63}" />
          </label>
          <label>
            Service name
            <input name="display_name" required maxLength={160} />
          </label>
          <label>
            Unit
            <select name="unit_id" required>
              {data.units
                .filter((u) => u.active)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.display_name}
                  </option>
                ))}
            </select>
          </label>
          <button className="primary" disabled={busy}>
            Add service
          </button>
        </form>
      </section>
    </section>
  );
}
