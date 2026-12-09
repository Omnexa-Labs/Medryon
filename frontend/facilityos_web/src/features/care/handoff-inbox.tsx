import { useState } from "react";
import type { Handoff } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";

export function HandoffInbox({
  incoming,
  outgoing,
  canDecline,
  operations,
}: {
  incoming: Handoff[];
  outgoing: Handoff[];
  canDecline: boolean;
  operations: OperationRunner;
}) {
  return (
    <section className="section-rule" aria-label="Responsibility transfers">
      <h2>Responsibility transfers</h2>
      <p>
        The sending team remains responsible until a named receiver accepts.
        Receiving a request or booking a place does not transfer care.
      </p>
      {!incoming.length && !outgoing.length && (
        <p className="empty">No handoffs awaiting a decision or follow-up.</p>
      )}
      {incoming.map((h) => (
        <Incoming
          key={`${h.id}-${h.version}`}
          handoff={h}
          canDecline={canDecline}
          operations={operations}
        />
      ))}
      {outgoing.map((h) => (
        <article className="task-item" key={h.id}>
          <h3>
            {h.status === "declined"
              ? "Declined — follow-up needed"
              : "Awaiting receiving acceptance"}
          </h3>
          <p>
            {h.patient?.display_name || h.patient_id} · {h.patient?.mrn}
          </p>
          <p>
            {h.source_service} → {h.target_service} ·{" "}
            {h.receiver_name || "Named receiving clinician"}
          </p>
          <p className="preserve">{h.summary}</p>
          {h.decision_reason && <p>Receiver’s reason: {h.decision_reason}</p>}
          <p>
            You retain responsibility. Review the patient and arrange the next
            step.
          </p>
        </article>
      ))}
    </section>
  );
}

function Incoming({
  handoff: h,
  canDecline,
  operations,
}: {
  handoff: Handoff;
  canDecline: boolean;
  operations: OperationRunner;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const busy = operations.busy || operations.uncertain;
  return (
    <article className="task-item">
      <h3>Offered responsibility</h3>
      <p>
        {h.patient?.display_name || h.patient_id} · {h.patient?.mrn}
      </p>
      <p>
        {h.sender_name || "Sending clinician"} · {h.source_service} →{" "}
        {h.target_service}
      </p>
      <p className="preserve">{h.summary}</p>
      <p>
        Acceptance transfers this care scope and its pending orders, result
        reviews and follow-up. It does not confirm physical arrival.
      </p>
      <label className="check-label">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
          disabled={busy}
        />{" "}
        I have reviewed the handoff and can take responsibility in{" "}
        {h.target_service}.
      </label>
      <div className="row-actions">
        <button
          className="primary"
          disabled={busy || !confirmed}
          onClick={() =>
            operations.execute(`handoffs/${h.id}/accept`, {}, h.version)
          }
        >
          Accept responsibility
        </button>
        {canDecline && !declining && (
          <button
            className="secondary"
            disabled={busy}
            onClick={() => setDeclining(true)}
          >
            Decline with reason
          </button>
        )}
      </div>
      {declining && (
        <form
          className="form-column"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!reason.trim()) return;
            await operations.execute(
              `handoffs/${h.id}/decline`,
              { reason: reason.trim() },
              h.version,
            );
          }}
        >
          <label>
            Reason for declining
            <textarea
              required
              maxLength={2000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <button className="secondary" disabled={busy || !reason.trim()}>
            Record refusal
          </button>
          <button
            type="button"
            className="quiet"
            disabled={busy}
            onClick={() => setDeclining(false)}
          >
            Keep reviewing
          </button>
        </form>
      )}
    </article>
  );
}
