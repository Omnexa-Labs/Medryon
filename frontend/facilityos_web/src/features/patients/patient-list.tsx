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
}) {
  const filtered = patients.filter((p) =>
    `${p.display_name} ${p.mrn}`.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <section className="patient-list" aria-label="Patient queue">
      <div className="queue-heading">
        <h2>{canRegister ? "Patients" : "My patients"}</h2>
        <p>{canRegister ? "Facility registry" : "Assigned care"}</p>
        <label className="search">
          <span className="sr-only">Search loaded patients</span>
          <input
            placeholder="Search name or MRN"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
          />
        </label>
        {canRegister ? (
          <button className="primary full" onClick={onRegister}>
            Register patient
          </button>
        ) : null}
      </div>
      <div className="queue-rows">
        {filtered.map((p) => (
          <button
            key={p.id}
            className={`patient-row ${p.id === selected ? "selected" : ""}`}
            onClick={() => onSelect(p.id)}
            aria-pressed={p.id === selected}
          >
            <strong>{p.display_name}</strong>
            <span>{p.mrn}</span>
          </button>
        ))}
        {!filtered.length ? (
          <p className="empty">No patients in this view.</p>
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
