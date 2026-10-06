import { useState } from "react";
import type { Escalation } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
import { acuities, arrivals } from "@/features/frontdoor/types";

function overdue(from: string, now: number) {
  const minutes = Math.max(
    0,
    Math.floor((now - new Date(from).getTime()) / 60000),
  );
  return minutes < 60
    ? `${minutes} min`
    : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** Overdue work raised to the member's service. Acknowledging does not take the work. */
export function ServiceInbox({
  items,
  readAt,
  canAcknowledge,
  canTake = false,
  timersRunning = true,
  operations,
}: {
  items: Escalation[];
  readAt: number;
  canAcknowledge: boolean;
  canTake?: boolean;
  timersRunning?: boolean;
  operations: OperationRunner;
}) {
  const [open, setOpen] = useState(""),
    [note, setNote] = useState("");
  const busy = operations.busy || operations.uncertain;
  return (
    <section className="section-rule" aria-label="Service inbox">
      <h2>Service inbox</h2>
      <p>
        Overdue work in your service. Acknowledging records that you have seen
        it; responsibility stays with the owner until the work is done.
      </p>
      {!timersRunning ? (
        <p className="chart-warning" role="alert">
          The escalation timers are not running, so newly overdue work is not
          being added here. Check the queue and your open work directly, and
          tell your administrator.
        </p>
      ) : null}
      {!items.length ? (
        <p className="empty">
          {timersRunning ? "Nothing is overdue." : "Nothing is listed."}
        </p>
      ) : null}
      {items.map((item) => (
        <article className="task-item" key={item.id}>
          <h3>
            {item.visit
              ? `Waiting beyond ${item.limit_minutes} min: ${item.patient.display_name}`
              : item.review
                ? item.review.critical
                  ? "Critical result not yet acknowledged"
                  : "Result not yet acknowledged"
                : "Required follow-up overdue"}
          </h3>
          {item.level === 2 ? (
            <p className="chart-warning">
              Not acknowledged in time. Raised to{" "}
              {item.escalated_to_name ||
                "facility administration; no service lead is available"}
              .
            </p>
          ) : null}
          <p>
            {item.patient.mrn} · overdue by {overdue(item.due_at, readAt)}
            {item.visit
              ? ` · ${
                  item.visit.acuity
                    ? acuities[item.visit.acuity] || item.visit.acuity
                    : "Not triaged"
                } · ${arrivals[item.visit.arrival_mode] || item.visit.arrival_mode}`
              : ""}
          </p>
          {item.review ? (
            <>
              <p>
                {item.review.mine
                  ? "This result is yours. Review it in the patient's orders and results."
                  : `Owner: ${item.review.owner_name || "a colleague in your service"}. The result is not shown here.`}
              </p>
              {canTake && !item.review.mine ? (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    operations.execute(
                      `result-reviews/${item.review!.id}/take`,
                      {},
                      item.review!.version,
                    )
                  }
                >
                  Take over this result review
                </button>
              ) : null}
            </>
          ) : item.task ? (
            <p>
              {item.task.mine
                ? "This follow-up is yours. Complete it from your open work."
                : `Owner: ${item.task.owner_name || "a colleague in your service"}`}
            </p>
          ) : (
            <p>Triage or accept this patient from the queue.</p>
          )}
          {item.acknowledged_at ? (
            <small>
              Acknowledged by {item.acknowledged_by_name || "a colleague"} ·{" "}
              {new Date(item.acknowledged_at).toLocaleString()} ·{" "}
              {item.acknowledgement_note}
            </small>
          ) : (
            <p className="chart-warning">Not yet acknowledged</p>
          )}
          {canAcknowledge && !item.acknowledged_at && open !== item.id ? (
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                setOpen(item.id);
                setNote("");
              }}
            >
              Acknowledge
            </button>
          ) : null}
          {open === item.id && !item.acknowledged_at ? (
            <form
              className="form-column"
              onSubmit={async (e) => {
                e.preventDefault();
                const result = await operations.execute(
                  `escalations/${item.id}/acknowledge`,
                  { note },
                  item.version,
                );
                if (result) setOpen("");
              }}
            >
              <label>
                What you are doing about it
                <textarea
                  required
                  maxLength={2000}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              <button className="primary" disabled={busy}>
                Record acknowledgement
              </button>
            </form>
          ) : null}
        </article>
      ))}
    </section>
  );
}
