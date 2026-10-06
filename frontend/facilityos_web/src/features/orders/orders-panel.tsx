import { useState } from "react";
import type {
  AvailableService,
  Chart,
  Membership,
  Order,
  Patient,
  Visit,
} from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
import { CollectForm } from "./collect-form";
import { ResultView } from "./result-view";
import { ReviewForm } from "./review-form";

const statuses: Record<string, string> = {
  requested: "Awaiting specimen",
  collected: "Specimen collected, not yet at the laboratory",
  in_progress: "In the laboratory",
  reported: "Reported",
  cancelled: "Cancelled",
};

function OrderForm({
  visit,
  services,
  operations,
}: {
  visit: Visit;
  services: AvailableService[];
  operations: OperationRunner;
}) {
  const [test, setTest] = useState(""),
    [specimen, setSpecimen] = useState(""),
    [priority, setPriority] = useState("routine"),
    [service, setService] = useState(""),
    [note, setNote] = useState("");
  return (
    <form
      className="chart-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const result = await operations.execute(
          `visits/${visit.id}/orders`,
          {
            test_name: test,
            specimen_type: specimen,
            priority,
            performing_service: service,
            clinical_note: note,
          },
          visit.version,
        );
        if (result) {
          setTest("");
          setSpecimen("");
          setNote("");
        }
      }}
    >
      <h3>Order a laboratory test</h3>
      <fieldset className="chart-fields">
        <label>
          Test
          <input
            required
            maxLength={160}
            value={test}
            onChange={(e) => setTest(e.target.value)}
          />
        </label>
        <label>
          Specimen
          <input
            required
            maxLength={160}
            placeholder="For example: venous blood"
            value={specimen}
            onChange={(e) => setSpecimen(e.target.value)}
          />
        </label>
        <label>
          Priority
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
          >
            <option value="routine">Routine</option>
            <option value="urgent">Urgent</option>
            <option value="stat">Immediate</option>
          </select>
        </label>
        <label>
          Laboratory service
          <select
            required
            value={service}
            onChange={(e) => setService(e.target.value)}
          >
            <option value="">Choose the performing service</option>
            {services.map((s) => (
              <option key={s.code} value={s.code}>
                {s.display_name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Clinical note for the laboratory, if any
          <input
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <button
          className="primary"
          disabled={operations.busy || operations.uncertain}
        >
          Place order
        </button>
      </fieldset>
    </form>
  );
}

/** Orders of the selected visit with their specimens, verified results and the owner's review. */
export function OrdersPanel({
  chart,
  visit,
  member,
  ownsVisit,
  services,
  operations,
}: {
  chart: Chart;
  visit: Visit;
  patient: Patient;
  member: Membership;
  ownsVisit: boolean;
  services: AvailableService[];
  operations: OperationRunner;
}) {
  const [action, setAction] = useState<{ id: string; kind: string } | null>(
      null,
    ),
    [reason, setReason] = useState("");
  const can = (privilege: string) => member.privileges.includes(privilege);
  const busy = operations.busy || operations.uncertain;
  const orders = (chart.orders || [])
    .filter((o) => o.visit_id === visit.id)
    .sort((a, b) => b.requested_at.localeCompare(a.requested_at));
  const item = (order: Order) => {
    const specimens = (chart.specimens || []).filter(
      (s) => s.order_id === order.id,
    );
    const results = (chart.results || [])
      .filter((r) => r.order_id === order.id)
      .sort((a, b) => b.revision - a.revision);
    const review = (chart.result_reviews || []).find(
      (r) =>
        r.order_id === order.id &&
        ["open", "acknowledged"].includes(r.status) &&
        r.owner_id === member.id,
    );
    return (
      <article className="task-item" key={order.id}>
        <h3>
          {order.test_name} · {statuses[order.status] || order.status}
        </h3>
        <p>
          {order.specimen_type} · {order.priority} · ordered{" "}
          {new Date(order.requested_at).toLocaleString()}
          {order.ended_reason ? ` · ${order.ended_reason}` : ""}
        </p>
        {specimens.map((s) => (
          <small key={s.id}>
            Specimen {s.accession} · {s.status}
            {s.rejected_reason ? `: ${s.rejected_reason}` : ""}
          </small>
        ))}
        {results.map((r, index) => (
          <ResultView key={r.id} result={r} latest={index === 0} />
        ))}
        {review && can("result.acknowledge") ? (
          <ReviewForm review={review} operations={operations} />
        ) : null}
        <div className="actions">
          {order.status === "requested" && can("specimen.collect") ? (
            <button
              className="secondary"
              disabled={busy}
              onClick={() => setAction({ id: order.id, kind: "collect" })}
            >
              Collect specimen
            </button>
          ) : null}
          {["requested", "collected"].includes(order.status) &&
          order.owner_id === member.id &&
          can("order.cancel") ? (
            <button
              className="quiet"
              disabled={busy}
              onClick={() => {
                setAction({ id: order.id, kind: "cancel" });
                setReason("");
              }}
            >
              Cancel order
            </button>
          ) : null}
        </div>
        {action?.id === order.id && action.kind === "collect" ? (
          <CollectForm
            order={order}
            operations={operations}
            onDone={() => setAction(null)}
          />
        ) : null}
        {action?.id === order.id && action.kind === "cancel" ? (
          <form
            className="inline-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const result = await operations.execute(
                `orders/${order.id}/cancel`,
                { reason },
                order.version,
              );
              if (result) setAction(null);
            }}
          >
            <label>
              Reason for cancelling
              <input
                required
                maxLength={2000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <button className="secondary" disabled={busy}>
              Confirm cancellation
            </button>
          </form>
        ) : null}
      </article>
    );
  };
  return (
    <section>
      <h2>Orders and results</h2>
      {!orders.length ? (
        <p className="empty">No orders for this visit.</p>
      ) : null}
      {orders.map(item)}
      {ownsVisit && visit.status === "active" && can("order.create") ? (
        <OrderForm visit={visit} services={services} operations={operations} />
      ) : null}
    </section>
  );
}
