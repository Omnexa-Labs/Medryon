import { useState } from "react";
import { flushSync } from "react-dom";
import type { Chart, Membership, Patient, Visit } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
import { SafetyPanel } from "./safety-panel";
import {
  blankItem,
  itemFields,
  type IssuedPrescription,
  type Prescription,
  type PrescriptionIntent,
  type PrescriptionItem,
} from "./types";

function ItemsTable({ items }: { items: PrescriptionItem[] }) {
  return (
    <ol>
      {items.map((item, index) => (
        <li key={index}>
          <strong>
            {item.medication} {item.strength} {item.form}
          </strong>
          : {item.dose}, {item.route}, {item.frequency}, for {item.duration}.
          Supply {item.quantity}. For {item.indication}.
          {item.instructions ? ` ${item.instructions}` : ""}
        </li>
      ))}
    </ol>
  );
}

function Editor({
  visit,
  draft,
  replaces,
  operations,
  onFrozen,
  onCancel,
}: {
  visit: Visit;
  draft: Prescription | null;
  replaces: string | null;
  operations: OperationRunner;
  onFrozen: (intent: PrescriptionIntent, draft: Prescription) => void;
  onCancel?: () => void;
}) {
  const [items, setItems] = useState<PrescriptionItem[]>(
      draft ? draft.items : [blankItem],
    ),
    [validUntil, setValidUntil] = useState(draft?.valid_until || ""),
    [repeats, setRepeats] = useState(String(draft?.repeats_allowed ?? 0)),
    [note, setNote] = useState(draft?.note || "");
  const busy = operations.busy || operations.uncertain;
  const body = {
    items,
    valid_until: validUntil,
    repeats_allowed: Number(repeats),
    note,
  };
  const set = (index: number, field: keyof PrescriptionItem, value: string) =>
    setItems((current) =>
      current.map((row, i) => (i === index ? { ...row, [field]: value } : row)),
    );
  async function save(): Promise<Prescription | null> {
    const result = draft
      ? await operations.execute<Prescription>(
          `prescriptions/${draft.id}`,
          body,
          draft.version,
          "PATCH",
        )
      : await operations.execute<Prescription>(
          `visits/${visit.id}/prescriptions`,
          { ...body, replaces_id: replaces },
          visit.version,
        );
    return result?.resource || null;
  }
  return (
    <form
      className="chart-form"
      onSubmit={async (e) => {
        e.preventDefault();
        // The review always freezes what was just saved, never an older draft.
        const current = await save();
        if (!current) return;
        const result = await operations.execute<PrescriptionIntent>(
          `prescriptions/${current.id}/issue-intents`,
          {},
          current.version,
        );
        if (result) onFrozen(result.resource, current);
      }}
    >
      <h3>
        {replaces
          ? "Replacement prescription"
          : draft
            ? "Prescription draft"
            : "New prescription"}
      </h3>
      {items.map((row, index) => (
        <fieldset className="chart-fields" key={index}>
          <legend>Medicine {index + 1}</legend>
          {itemFields.map(([field, label, required]) => (
            <label key={field}>
              {label}
              <input
                required={required}
                maxLength={field === "instructions" ? 2000 : 160}
                value={row[field]}
                onChange={(e) => set(index, field, e.target.value)}
              />
            </label>
          ))}
        </fieldset>
      ))}
      <div className="actions">
        <button
          type="button"
          className="quiet"
          disabled={items.length >= 20}
          onClick={() => setItems((current) => [...current, blankItem])}
        >
          Add another medicine
        </button>
        {items.length > 1 ? (
          <button
            type="button"
            className="quiet"
            onClick={() => setItems((current) => current.slice(0, -1))}
          >
            Remove last medicine
          </button>
        ) : null}
      </div>
      <fieldset className="chart-fields">
        <label>
          Valid until
          <input
            type="date"
            required
            value={validUntil}
            onChange={(e) => setValidUntil(e.target.value)}
          />
        </label>
        <label>
          Repeats allowed
          <input
            type="number"
            min={0}
            max={11}
            required
            value={repeats}
            onChange={(e) => setRepeats(e.target.value)}
          />
        </label>
        <label>
          Note to the pharmacy, if any
          <input
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      </fieldset>
      <div className="actions">
        <button className="primary" disabled={busy}>
          Save and review before issuing
        </button>
        {onCancel ? (
          <button type="button" className="quiet" onClick={onCancel}>
            Close without saving
          </button>
        ) : null}
      </div>
    </form>
  );
}

function Review({
  intent,
  draft,
  operations,
  onDone,
}: {
  intent: PrescriptionIntent;
  draft: Prescription;
  operations: OperationRunner;
  onDone: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false),
    [acknowledged, setAcknowledged] = useState(false),
    [reason, setReason] = useState("");
  const matched = intent.safety.name_matches.length > 0;
  return (
    <form
      className="review-panel"
      onSubmit={async (e) => {
        e.preventDefault();
        const result = await operations.execute(
          `prescription-intents/${intent.id}/issue`,
          {
            challenge: intent.challenge,
            professional_confirmation: true,
            safety_acknowledged: true,
            override_reason: reason,
          },
          intent.version,
        );
        if (result) onDone();
      }}
    >
      <h3>Review before issuing</h3>
      <p>
        This is exactly what will be issued. It expires at{" "}
        {new Date(intent.expires_at).toLocaleTimeString()}; a change to the
        chart or the draft needs a new review.
      </p>
      <ItemsTable items={draft.items} />
      <p>
        Valid until {draft.valid_until} · repeats allowed:{" "}
        {draft.repeats_allowed}
        {draft.note ? ` · ${draft.note}` : ""}
      </p>
      <SafetyPanel safety={intent.safety} />
      {matched ? (
        <label>
          Reason for prescribing despite the recorded allergy
          <textarea
            required
            maxLength={2000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
      ) : null}
      <label className="check">
        <input
          type="checkbox"
          checked={acknowledged}
          onChange={(e) => setAcknowledged(e.target.checked)}
        />
        I have read the recorded allergies and medicines, and I know
        interactions and doses were not checked by the system.
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        I confirm this prescription as the responsible clinician.
      </label>
      <div className="actions">
        <button
          className="primary"
          disabled={
            operations.busy ||
            operations.uncertain ||
            !confirmed ||
            !acknowledged
          }
        >
          Issue prescription
        </button>
        <button type="button" className="quiet" onClick={onDone}>
          Back to the draft
        </button>
      </div>
    </form>
  );
}

function IssuedView({
  issued,
  record,
  patient,
  printing,
}: {
  issued: IssuedPrescription;
  record?: Prescription;
  patient: Patient;
  /** Only the prescription chosen for printing is laid out on the printed page. */
  printing: boolean;
}) {
  const current = record?.status === "issued";
  return (
    <article
      className={`signed-note ${printing ? "printable" : ""} ${current ? "" : "chart-error-entry"}`}
    >
      <h3>
        Prescription · {new Date(issued.issued_at).toLocaleString()}
        {current
          ? ""
          : ` · ${record?.status || "withdrawn"}: ${record?.ended_reason || ""}`}
      </h3>
      <p>
        {patient.display_name} · {patient.mrn}
        {patient.date_of_birth ? ` · born ${patient.date_of_birth}` : ""}
      </p>
      <ItemsTable items={issued.items} />
      <p>
        Valid until {issued.valid_until} · repeats allowed:{" "}
        {issued.repeats_allowed}
        {issued.note ? ` · ${issued.note}` : ""}
      </p>
      {issued.safety_override_reason ? (
        <p>
          Prescribed despite a recorded allergy of the same name. Reason:{" "}
          {issued.safety_override_reason}
        </p>
      ) : null}
      <small>
        Issued by {issued.prescriber_name}. Institutional attestation (
        {issued.signing_scheme}), not a personal legal signature. Record{" "}
        {issued.payload_hash.slice(0, 12)}.
      </small>
    </article>
  );
}

/** Prescriptions of the selected visit: draft, frozen review, issue, withdraw and replace. */
export function PrescriptionsPanel({
  chart,
  visit,
  patient,
  member,
  ownsVisit,
  operations,
}: {
  chart: Chart;
  visit: Visit;
  patient: Patient;
  member: Membership;
  ownsVisit: boolean;
  operations: OperationRunner;
}) {
  const [review, setReview] = useState<{
      intent: PrescriptionIntent;
      draft: Prescription;
    } | null>(null),
    [editing, setEditing] = useState<{ replaces: string | null } | null>(null),
    [cancelling, setCancelling] = useState(""),
    [printing, setPrinting] = useState(""),
    [reason, setReason] = useState("");
  const can = (privilege: string) => member.privileges.includes(privilege);
  const busy = operations.busy || operations.uncertain;
  const prescriptions = (chart.prescriptions || []).filter(
    (p) => p.visit_id === visit.id,
  );
  const issued = (chart.issued_prescriptions || [])
    .filter((p) => p.visit_id === visit.id)
    .sort((a, b) => b.issued_at.localeCompare(a.issued_at));
  const draft =
    prescriptions.find(
      (p) => p.status === "draft" && p.prescriber_id === member.id,
    ) || null;
  const writable =
    ownsVisit && visit.status === "active" && can("prescription.draft");
  // A review is only good for the chart revision and draft version it froze.
  const valid =
    review &&
    draft &&
    review.draft.id === draft.id &&
    review.draft.version === draft.version
      ? review
      : null;
  return (
    <section>
      <h2>Prescriptions</h2>
      {!issued.length && !draft ? (
        <p className="empty">No prescription for this visit.</p>
      ) : null}
      {issued.map((item) => {
        const record = prescriptions.find((p) => p.id === item.prescription_id);
        return (
          <div key={item.id}>
            <IssuedView
              issued={item}
              record={record}
              patient={patient}
              printing={printing === item.id}
            />
            {record?.status === "issued" ? (
              <div className="actions">
                <button
                  className="quiet"
                  onClick={() => {
                    flushSync(() => setPrinting(item.id));
                    window.print();
                  }}
                >
                  Print
                </button>
                {writable && can("prescription.cancel") ? (
                  <>
                    <button
                      className="quiet"
                      disabled={busy || !!draft}
                      onClick={() => setEditing({ replaces: record.id })}
                    >
                      Replace
                    </button>
                    <button
                      className="quiet"
                      disabled={busy}
                      onClick={() => {
                        setCancelling(record.id);
                        setReason("");
                      }}
                    >
                      Withdraw
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}
            {cancelling === record?.id ? (
              <form
                className="inline-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const result = await operations.execute(
                    `prescriptions/${record.id}/cancel`,
                    { reason },
                    record.version,
                  );
                  if (result) setCancelling("");
                }}
              >
                <label>
                  Reason for withdrawing
                  <input
                    required
                    maxLength={2000}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
                <button className="secondary" disabled={busy}>
                  Confirm withdrawal
                </button>
              </form>
            ) : null}
          </div>
        );
      })}
      {writable && valid ? (
        <Review
          key={valid.intent.id}
          intent={valid.intent}
          draft={valid.draft}
          operations={operations}
          onDone={() => setReview(null)}
        />
      ) : writable && (draft || editing) ? (
        <Editor
          key={draft ? `${draft.id}:${draft.version}` : "new"}
          visit={visit}
          draft={draft}
          replaces={draft ? draft.replaces_id : (editing?.replaces ?? null)}
          operations={operations}
          onFrozen={(intent, saved) => {
            setReview({ intent, draft: saved });
            setEditing(null);
          }}
          onCancel={draft ? undefined : () => setEditing(null)}
        />
      ) : writable ? (
        <button
          className="primary"
          disabled={busy}
          onClick={() => setEditing({ replaces: null })}
        >
          New prescription
        </button>
      ) : null}
    </section>
  );
}
