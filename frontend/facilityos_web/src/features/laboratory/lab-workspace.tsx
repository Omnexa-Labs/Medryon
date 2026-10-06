"use client";
import { useCallback, useEffect, useState } from "react";
import { request } from "@/lib/api";
import type {
  Identity,
  LabReport,
  LabResult,
  Order,
  Page,
  ResultValue,
  Specimen,
} from "@/lib/types";
import type { PatientSummary } from "@/features/frontdoor/types";
import { useOperation } from "@/features/workspace/use-operation";
import type { OperationRunner } from "@/features/workspace/use-operation";
import { NotificationBell } from "@/features/notifications/notification-bell";
import { CollectForm } from "@/features/orders/collect-form";
import { ResultView, ValuesTable } from "@/features/orders/result-view";

export interface LabItem {
  order: Order;
  patient: PatientSummary;
  specimens: Specimen[];
  reports: LabReport[];
  result?: LabResult | null;
}
const blank: ResultValue = {
  analyte: "",
  value: "",
  unit: "",
  reference_range: "",
  flag: "",
};

function ValuesForm({
  item,
  operations,
  amend,
  onDone,
}: {
  item: LabItem;
  operations: OperationRunner;
  /** The verified result being amended; its values are the starting point. */
  amend?: LabResult;
  onDone?: () => void;
}) {
  const report = item.reports[0];
  const [rows, setRows] = useState<ResultValue[]>(
      report ? report.values : amend ? amend.values : [blank],
    ),
    [comment, setComment] = useState(report?.comment || amend?.comment || ""),
    [reason, setReason] = useState("");
  const set = (index: number, field: keyof ResultValue, value: string) =>
    setRows((current) =>
      current.map((row, i) => (i === index ? { ...row, [field]: value } : row)),
    );
  return (
    <form
      className="chart-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const result = await (report
          ? operations.execute(
              `laboratory/reports/${report.id}`,
              { values: rows, comment },
              report.version,
              "PATCH",
            )
          : operations.execute(
              `orders/${item.order.id}/reports`,
              { values: rows, comment, amendment_reason: amend ? reason : "" },
              item.order.version,
            ));
        if (result) onDone?.();
      }}
    >
      <h3>
        {report
          ? "Edit entered values"
          : amend
            ? "Amend reported result"
            : "Enter values"}
      </h3>
      {amend && !report ? (
        <label>
          Reason for amendment
          <input
            required
            maxLength={2000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
      ) : null}
      {rows.map((row, index) => (
        <fieldset className="chart-fields" key={index}>
          <legend>Value {index + 1}</legend>
          <label>
            Test
            <input
              required
              maxLength={160}
              value={row.analyte}
              onChange={(e) => set(index, "analyte", e.target.value)}
            />
          </label>
          <label>
            Value
            <input
              required
              maxLength={64}
              value={row.value}
              onChange={(e) => set(index, "value", e.target.value)}
            />
          </label>
          <label>
            Unit
            <input
              maxLength={32}
              value={row.unit}
              onChange={(e) => set(index, "unit", e.target.value)}
            />
          </label>
          <label>
            Reference range
            <input
              maxLength={64}
              value={row.reference_range}
              onChange={(e) => set(index, "reference_range", e.target.value)}
            />
          </label>
          <label>
            Your assessment
            <select
              required
              value={row.flag}
              onChange={(e) => set(index, "flag", e.target.value)}
            >
              <option value="">Choose an assessment</option>
              <option value="normal">Within range</option>
              <option value="abnormal">Abnormal</option>
              <option value="critical">Critical</option>
              <option value="not_assessed">Not assessed</option>
            </select>
          </label>
        </fieldset>
      ))}
      <div className="actions">
        <button
          type="button"
          className="quiet"
          disabled={rows.length >= 50}
          onClick={() => setRows((current) => [...current, blank])}
        >
          Add another value
        </button>
        {rows.length > 1 ? (
          <button
            type="button"
            className="quiet"
            onClick={() => setRows((current) => current.slice(0, -1))}
          >
            Remove last value
          </button>
        ) : null}
      </div>
      <label>
        Laboratory comment, if any
        <input
          maxLength={2000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </label>
      <button
        className="secondary"
        disabled={operations.busy || operations.uncertain}
      >
        {report ? "Save entered values" : "Save values for verification"}
      </button>
    </form>
  );
}

export function LabOrder({
  item,
  can,
  operations,
}: {
  item: LabItem;
  can: (privilege: string) => boolean;
  operations: OperationRunner;
}) {
  const [accession, setAccession] = useState(""),
    [reason, setReason] = useState(""),
    [rejecting, setRejecting] = useState(false);
  const busy = operations.busy || operations.uncertain;
  const { order, patient } = item;
  const specimen = item.specimens.find((s) => s.status !== "rejected");
  const report = item.reports[0];
  return (
    <article className="task-item">
      <h3>
        {order.test_name} · {order.priority}
      </h3>
      <p>
        {patient.display_name} · {patient.mrn}
        {patient.date_of_birth ? ` · born ${patient.date_of_birth}` : ""} ·{" "}
        {patient.sex}
      </p>
      <p>
        {order.specimen_type}
        {order.clinical_note ? ` · Note: ${order.clinical_note}` : ""} ·
        requested {new Date(order.requested_at).toLocaleString()}
      </p>
      {item.specimens.map((s) => (
        <small key={s.id}>
          Specimen {s.accession} · {s.status}
          {s.rejected_reason ? `: ${s.rejected_reason}` : ""}
        </small>
      ))}
      {order.status === "requested" && can("specimen.collect") ? (
        <CollectForm order={order} operations={operations} />
      ) : null}
      {specimen?.status === "collected" && can("specimen.receive") ? (
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            void operations.execute(
              `specimens/${specimen.id}/receive`,
              { accession },
              specimen.version,
            );
          }}
        >
          <label>
            Accession number on the specimen label
            <input
              required
              maxLength={32}
              autoComplete="off"
              value={accession}
              onChange={(e) => setAccession(e.target.value)}
            />
          </label>
          <button className="secondary" disabled={busy}>
            Receive specimen
          </button>
        </form>
      ) : null}
      {order.status === "in_progress" &&
      can(report ? "result.update" : "result.record") ? (
        <ValuesForm
          key={report ? `${report.id}:${report.version}` : "new"}
          item={item}
          operations={operations}
        />
      ) : null}
      {report && can("result.verify") ? (
        <div className="chart-review">
          <h3>Entered values awaiting verification</h3>
          <ValuesTable values={report.values} />
          <p>
            Verifying releases this report to the clinician and cannot be
            undone; a later change is an amendment.
          </p>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              operations.execute(
                `laboratory/reports/${report.id}/verify`,
                {},
                report.version,
              )
            }
          >
            Verify and release report
          </button>
        </div>
      ) : null}
      {specimen && !report && can("specimen.reject") ? (
        rejecting ? (
          <form
            className="inline-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const result = await operations.execute(
                `specimens/${specimen.id}/reject`,
                { reason },
                specimen.version,
              );
              if (result) setRejecting(false);
            }}
          >
            <label>
              Reason the specimen cannot be used
              <input
                required
                maxLength={2000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <button className="secondary" disabled={busy}>
              Confirm rejection
            </button>
          </form>
        ) : (
          <button
            className="quiet"
            disabled={busy}
            onClick={() => setRejecting(true)}
          >
            Reject specimen
          </button>
        )
      ) : null}
    </article>
  );
}

/** A reported order: its latest result, and the amendment the laboratory is preparing. */
export function ReportedOrder({
  item,
  can,
  operations,
}: {
  item: LabItem;
  can: (privilege: string) => boolean;
  operations: OperationRunner;
}) {
  const [amending, setAmending] = useState(false);
  const busy = operations.busy || operations.uncertain;
  const { order, patient, result } = item;
  const report = item.reports[0];
  return (
    <article className="task-item">
      <h3>{order.test_name}</h3>
      <p>
        {patient.display_name} · {patient.mrn}
        {patient.date_of_birth ? ` · born ${patient.date_of_birth}` : ""}
      </p>
      {result ? <ResultView result={result} latest /> : null}
      {report ? (
        <div className="chart-review">
          <h3>Amendment awaiting verification</h3>
          <ValuesTable values={report.values} />
          <p>
            Verifying releases the amended report. The clinician must review it
            again, and the earlier version stays on record.
          </p>
          {can("result.verify") ? (
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                operations.execute(
                  `laboratory/reports/${report.id}/verify`,
                  {},
                  report.version,
                )
              }
            >
              Verify and release amendment
            </button>
          ) : null}
        </div>
      ) : amending && result ? (
        <ValuesForm
          item={item}
          amend={result}
          operations={operations}
          onDone={() => setAmending(false)}
        />
      ) : can("result.record") && result ? (
        <button
          className="secondary"
          disabled={busy}
          onClick={() => setAmending(true)}
        >
          Amend this result
        </button>
      ) : null}
    </article>
  );
}

/** The laboratory's own workspace: its worklist only, with no patient chart. */
export function LabWorkspace({
  identity,
  onLogout,
  onDemoChange,
}: {
  identity: Identity;
  onLogout: () => void;
  onDemoChange?: (actor: string) => void;
}) {
  const member = identity.context!.membership;
  const [page, setPage] = useState<Page<LabItem>>({
      items: [],
      next_cursor: null,
    }),
    [error, setError] = useState(""),
    [view, setView] = useState("Worklist");
  const show = useCallback((value: Page<LabItem>) => {
    setPage(value);
    setError("");
  }, []);
  // Never keep showing a worklist the member may no longer be allowed to see.
  const fail = useCallback((failure: unknown) => {
    setPage({ items: [], next_cursor: null });
    setError(
      failure instanceof Error ? failure.message : "Worklist unavailable.",
    );
  }, []);
  const path = `/api/facilityos/laboratory/${view === "Reported" ? "reported" : "worklist"}`;
  const load = useCallback(async () => {
    try {
      show(await request<Page<LabItem>>(path, identity.scope));
    } catch (failure) {
      fail(failure);
      throw failure;
    }
  }, [identity.scope, path, show, fail]);
  useEffect(() => {
    const controller = new AbortController();
    request<Page<LabItem>>(path, identity.scope, {
      signal: controller.signal,
    }).then(show, (failure) => {
      if (!controller.signal.aborted) fail(failure);
    });
    return () => controller.abort();
  }, [identity.scope, path, show, fail]);
  const operations = useOperation(identity.scope, load);
  const busy = operations.busy || operations.uncertain;
  const can = (privilege: string) => member.privileges.includes(privilege);
  return (
    <div className="app-shell">
      <header className="topbar">
        <strong className="brand">MedAPP FacilityOS</strong>
        <span className="facility-name">{identity.context!.label}</span>
        <div className="session-controls">
          <NotificationBell scope={identity.scope} />
          {identity.demo && onDemoChange ? (
            <select
              aria-label="Demonstration role"
              value="lab_technician"
              disabled={busy}
              onChange={(e) => onDemoChange(e.target.value)}
            >
              <option value="lab_technician">Laboratory</option>
              <option value="clinician">Clinician</option>
              <option value="nurse">Nurse</option>
              <option value="registrar">Registrar</option>
            </select>
          ) : (
            <span>Laboratory · {member.service}</span>
          )}
          <button className="quiet" onClick={onLogout} disabled={busy}>
            Sign out
          </button>
        </div>
      </header>
      <main className="admin-main">
        <nav className="tabs" aria-label="Laboratory views">
          {["Worklist", "Reported"].map((value) => (
            <button
              key={value}
              className={view === value ? "active" : ""}
              disabled={busy}
              onClick={() => {
                setPage({ items: [], next_cursor: null });
                setView(value);
              }}
            >
              {value}
            </button>
          ))}
        </nav>
        <div className="chart-section-heading">
          <h1>
            {view === "Reported" ? "Reported results" : "Laboratory worklist"}
          </h1>
          <button
            className="secondary"
            disabled={busy}
            onClick={() => load().catch(() => undefined)}
          >
            Refresh worklist
          </button>
        </div>
        <p>
          {view === "Reported"
            ? `Results ${member.service} has released, newest first. A change to a released result is an amendment with a reason.`
            : `Open orders for ${member.service}, oldest request first. Reported orders move to Reported.`}
        </p>
        {!page.items.length && !error ? (
          <p className="empty">
            {view === "Reported" ? "No reported results." : "No open orders."}
          </p>
        ) : null}
        {page.items.map((item) =>
          view === "Reported" ? (
            <ReportedOrder
              key={`${item.order.id}:${item.result?.id}:${item.reports[0]?.version}`}
              item={item}
              can={can}
              operations={operations}
            />
          ) : (
            <LabOrder
              key={`${item.order.id}:${item.order.version}`}
              item={item}
              can={can}
              operations={operations}
            />
          ),
        )}
        {page.next_cursor ? (
          <button
            className="secondary"
            disabled={busy}
            onClick={() =>
              request<Page<LabItem>>(
                `${path}?after=${encodeURIComponent(page.next_cursor!)}`,
                identity.scope,
              ).then(
                (next) =>
                  setPage((current) => ({
                    ...next,
                    items: [...current.items, ...next.items],
                  })),
                (failure) => setError(failure.message),
              )
            }
          >
            Load more orders
          </button>
        ) : null}
      </main>
      {error || operations.error ? (
        <div className="error-banner" role="alert">
          <p>{operations.error || error}</p>
          {operations.uncertain ? (
            <button
              className="secondary"
              disabled={operations.busy}
              onClick={operations.retry}
            >
              Retry same request
            </button>
          ) : null}
        </div>
      ) : null}
      {identity.demo ? (
        <footer>Synthetic demonstration · No patient data</footer>
      ) : null}
    </div>
  );
}
