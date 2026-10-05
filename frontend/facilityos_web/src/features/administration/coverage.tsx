import type { OperationRunner } from "@/features/workspace/use-operation";
import type { Coverage } from "./types";
export function CoverageList({
  items,
  canAccept,
  operations,
}: {
  items: Coverage[];
  canAccept: boolean;
  operations: OperationRunner;
}) {
  return (
    <section className="section-rule">
      <h2>Service coverage</h2>
      <p>
        Outstanding work remains here until an eligible successor accepts
        responsibility.
      </p>
      {items.length ? (
        items.map((item) => (
          <article className="admin-card" key={item.id}>
            <h3>{item.service}</h3>
            <p>{item.reason}</p>
            <p>
              {item.scope_count} care responsibilities · {item.task_count} open
              tasks
            </p>
            {canAccept ? (
              <button
                className="primary"
                disabled={operations.busy || operations.uncertain}
                onClick={() =>
                  operations.execute(
                    `coverage/${item.id}/accept`,
                    {},
                    item.version,
                  )
                }
              >
                Accept coverage
              </button>
            ) : (
              <p>Awaiting an eligible clinician’s acceptance.</p>
            )}
          </article>
        ))
      ) : (
        <p>No coverage requests awaiting acceptance.</p>
      )}
    </section>
  );
}
