import type { Patient } from "@/lib/types";
export function PatientList({
  patients,
  selected,
  onSelect,
  search,
  onSearch,
  canRegister,
  onRegister,
  more,
  onMore,
  busy,
  results,
  onFind,
  onClear,
}: {
  patients: Patient[];
  selected: string | null;
  onSelect: (id: string) => void;
  search: string;
  onSearch: (value: string) => void;
  canRegister: boolean;
  onRegister: () => void;
  more: boolean;
  onMore: () => void;
  busy: boolean;
  results: boolean;
  onFind: () => void;
  onClear: () => void;
}) {
  return (
    <section className="patient-list" aria-label="Patient queue">
      <div className="queue-heading">
        <h2>{canRegister ? "Patients" : "My patients"}</h2>
        <p>
          {results
            ? `Search results${canRegister ? "" : " in your care scope"}`
            : canRegister
              ? "Facility registry"
              : "Assigned care"}
        </p>
        <form
          className="search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            if (search.trim().length >= 2) onFind();
          }}
        >
          <label>
            <span className="sr-only">Search name, MRN or phone</span>
            <input
              placeholder="Search name, MRN or phone"
              value={search}
              minLength={2}
              maxLength={160}
              onChange={(e) => onSearch(e.target.value)}
            />
          </label>
          <button className="secondary" disabled={busy}>
            Search
          </button>
          {results ? (
            <button type="button" className="quiet" onClick={onClear}>
              Clear
            </button>
          ) : null}
        </form>
        {canRegister ? (
          <button className="primary full" onClick={onRegister}>
            Register patient
          </button>
        ) : null}
      </div>
      <div className="queue-rows">
        {patients.map((p) => (
          <button
            key={p.id}
            className={`patient-row ${p.id === selected ? "selected" : ""}`}
            onClick={() => onSelect(p.id)}
            aria-pressed={p.id === selected}
          >
            <strong>{p.display_name}</strong>
            <span>
              {p.mrn}
              {p.record_status === "duplicate" ? " · duplicate record" : ""}
            </span>
          </button>
        ))}
        {!patients.length ? (
          <p className="empty">
            {results ? "No matching patients." : "No patients in this view."}
          </p>
        ) : null}
      </div>
      {more ? (
        <button className="quiet" disabled={busy} onClick={onMore}>
          Load more patients
        </button>
      ) : null}
    </section>
  );
}
