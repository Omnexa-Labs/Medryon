"use client";
import { useCallback, useEffect, useState } from "react";
import { request } from "@/lib/api";
import type { Patient } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
import { DemographicsForm } from "./demographics-form";
import { MedappLink } from "./medapp-link";
import {
  identifierSystems,
  matchReasons,
  type IdentityDetail,
  type IdentityReview,
} from "./types";

function ReviewItem({
  review,
  patient,
  operations,
  onDone,
}: {
  review: IdentityReview;
  patient: Patient;
  operations: OperationRunner;
  onDone: () => void;
}) {
  const [decision, setDecision] = useState(""),
    [reason, setReason] = useState("");
  const open = review.status === "open";
  const surviving =
    review.surviving_id === patient.id ? patient.mrn : review.other.mrn;
  return (
    <article className="chart-review">
      <h3>
        {review.other.display_name} · {review.other.mrn}
      </h3>
      <p>
        {review.other.date_of_birth
          ? `Born ${review.other.date_of_birth}`
          : "Date of birth not recorded"}{" "}
        · {review.reasons.map((r) => matchReasons[r] || r).join("; ")}
      </p>
      <p className={open ? "chart-warning" : ""}>
        {open
          ? "Awaiting an identity decision"
          : review.status === "duplicate"
            ? `Same person. Continuing record: ${surviving}. Both records share one view of structured facts; reopening separates them.`
            : "Decided: different people"}
      </p>
      <small>Registration note: {review.opened_reason}</small>
      {review.history.map((h) => (
        <small key={h.decided_at}>
          {new Date(h.decided_at).toLocaleString()} · {h.decision} · {h.reason}
        </small>
      ))}
      <form
        className="form-column"
        onSubmit={async (e) => {
          e.preventDefault();
          const duplicate = decision.startsWith("duplicate:");
          const result = await operations.execute(
            `identity-reviews/${review.id}/resolve`,
            {
              decision: duplicate ? "duplicate" : decision,
              surviving_id: duplicate ? decision.slice(10) : null,
              reason,
            },
            review.version,
          );
          if (result) {
            setReason("");
            setDecision("");
            onDone();
          }
        }}
      >
        <label>
          Decision
          <select
            required
            value={decision}
            onChange={(e) => setDecision(e.target.value)}
          >
            <option value="">Choose a decision</option>
            {open ? (
              <>
                <option value="distinct">Different people</option>
                <option value={`duplicate:${patient.id}`}>
                  Same person: continue with {patient.mrn}
                </option>
                <option value={`duplicate:${review.other.id}`}>
                  Same person: continue with {review.other.mrn}
                </option>
              </>
            ) : (
              <option value="open">Reopen this decision</option>
            )}
          </select>
        </label>
        <label>
          Evidence or reason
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
          Record identity decision
        </button>
      </form>
    </article>
  );
}

/** Identifiers and duplicate reviews for registration staff; no clinical content. */
export function IdentityPanel({
  patient,
  scope,
  operations,
  onPatient,
}: {
  patient: Patient;
  scope: string;
  operations: OperationRunner;
  /** Told the corrected record, so a header shown elsewhere does not keep the old name. */
  onPatient?: (patient: Patient) => void;
}) {
  const [correcting, setCorrecting] = useState(false);
  const [detail, setDetail] = useState<IdentityDetail | null>(null),
    [error, setError] = useState(""),
    [system, setSystem] = useState("phone"),
    [value, setValue] = useState(""),
    [retiring, setRetiring] = useState(""),
    [reason, setReason] = useState("");
  const path = `/api/facilityos/patients/${patient.id}/identity`;
  const show = useCallback((value: IdentityDetail) => {
    setDetail(value);
    setError("");
  }, []);
  const fail = useCallback((failure: unknown) => {
    setDetail(null);
    setError(
      failure instanceof Error
        ? failure.message
        : "Identity details are unavailable.",
    );
  }, []);
  const load = () => request<IdentityDetail>(path, scope).then(show, fail);
  useEffect(() => {
    const controller = new AbortController();
    request<IdentityDetail>(path, scope, { signal: controller.signal }).then(
      show,
      (failure) => {
        if (!controller.signal.aborted) fail(failure);
      },
    );
    return () => controller.abort();
  }, [path, scope, show, fail]);
  const busy = operations.busy || operations.uncertain;
  if (!detail)
    return (
      <section className="section-rule">
        <h2>Identity</h2>
        <p
          className={error ? "error-text" : "empty"}
          role={error ? "alert" : undefined}
        >
          {error || "Loading identity details…"}
        </p>
      </section>
    );
  return (
    <section className="section-rule">
      <h2>Identity</h2>
      {detail.patient.record_status === "duplicate" ? (
        <p className="chart-warning" role="status">
          This record is marked as a duplicate. New visits use the continuing
          record.
        </p>
      ) : null}
      <dl className="identity-list">
        <div>
          <dt>Date of birth</dt>
          <dd>{detail.patient.date_of_birth || "Not recorded"}</dd>
        </div>
        <div>
          <dt>Sex</dt>
          <dd>{detail.patient.sex || "unknown"}</dd>
        </div>
        {detail.identifiers.map((i) => (
          <div key={i.id} className={i.status === "retired" ? "retired" : ""}>
            <dt>{identifierSystems[i.system] || i.system}</dt>
            <dd>
              {i.value}
              {i.status === "retired" ? (
                <small> · retired: {i.retired_reason}</small>
              ) : (
                <button
                  className="quiet"
                  disabled={busy}
                  onClick={() => {
                    setRetiring(i.id);
                    setReason("");
                  }}
                >
                  Retire
                </button>
              )}
            </dd>
            {retiring === i.id ? (
              <form
                className="inline-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const result = await operations.execute(
                    `patient-identifiers/${i.id}/retire`,
                    { reason },
                    i.version,
                  );
                  if (result) {
                    setRetiring("");
                    await load();
                  }
                }}
              >
                <label>
                  Reason for retiring this identifier
                  <input
                    required
                    maxLength={2000}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
                <button className="secondary" disabled={busy}>
                  Confirm retirement
                </button>
              </form>
            ) : null}
          </div>
        ))}
      </dl>
      <form
        className="inline-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const result = await operations.execute(
            `patients/${patient.id}/identifiers`,
            { system, value },
            detail.patient.version,
          );
          if (result) {
            setValue("");
            await load();
          }
        }}
      >
        <label>
          Identifier type
          <select value={system} onChange={(e) => setSystem(e.target.value)}>
            {Object.entries(identifierSystems).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Identifier value
          <input
            required
            maxLength={64}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
        <button className="secondary" disabled={busy}>
          Add identifier
        </button>
      </form>
      {correcting ? (
        <DemographicsForm
          key={detail.patient.version}
          patient={detail.patient}
          operations={operations}
          onCancel={() => setCorrecting(false)}
          onDone={async () => {
            setCorrecting(false);
            const next = await request<IdentityDetail>(path, scope).catch(
              () => null,
            );
            if (next) {
              show(next);
              onPatient?.(next.patient);
            } else await load();
          }}
        />
      ) : (
        <button
          className="quiet"
          disabled={busy}
          onClick={() => setCorrecting(true)}
        >
          Correct name, date of birth or sex
        </button>
      )}
      {(detail.changes || []).map((change) => (
        <small key={change.id}>
          Corrected {new Date(change.changed_at).toLocaleString()}:{" "}
          {Object.keys(change.after)
            .filter((field) => change.before[field] !== change.after[field])
            .map(
              (field) =>
                `${field.replaceAll("_", " ")} was “${change.before[field] ?? "not recorded"}”`,
            )
            .join("; ")}
          . Reason: {change.reason}
        </small>
      ))}
      <MedappLink
        patient={detail.patient}
        links={detail.links || []}
        operations={operations}
        onDone={load}
      />
      {detail.reviews.length ? (
        <>
          <h2>Possible duplicate records</h2>
          {detail.reviews.map((review) => (
            <ReviewItem
              key={review.id}
              review={review}
              patient={detail.patient}
              operations={operations}
              onDone={load}
            />
          ))}
        </>
      ) : null}
    </section>
  );
}
