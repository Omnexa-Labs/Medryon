import type { OperationRunner } from "@/features/workspace/use-operation";
import type { Configuration } from "./types";
const value = (data: FormData, key: string) => String(data.get(key) ?? "");
export function ConfigurationForms({
  data,
  operations,
}: {
  data: Configuration;
  operations: OperationRunner;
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
            if (
              await operations.execute(
                "administration/services",
                Object.fromEntries(new FormData(form)),
              )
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
