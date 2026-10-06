import { useState } from "react";
import type { Order } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";

/** The collector types who the specimen came from; the server blocks a different patient. */
export function CollectForm({
  order,
  operations,
  onDone,
}: {
  order: Order;
  operations: OperationRunner;
  onDone?: () => void;
}) {
  const [mrn, setMrn] = useState(""),
    [name, setName] = useState("");
  return (
    <form
      className="form-column"
      onSubmit={async (e) => {
        e.preventDefault();
        const result = await operations.execute(
          `orders/${order.id}/specimens`,
          {
            confirmed_mrn: mrn,
            confirmed_name: name,
            specimen_type: "",
            collected_at: new Date().toISOString(),
          },
          order.version,
        );
        if (result) {
          setMrn("");
          setName("");
          onDone?.();
        }
      }}
    >
      <p>
        Ask the patient their name and check their MRN before collecting{" "}
        {order.specimen_type.toLowerCase()}. Type both as confirmed.
      </p>
      <label>
        Patient name as confirmed
        <input
          required
          maxLength={160}
          autoComplete="off"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        MRN as confirmed
        <input
          required
          maxLength={64}
          autoComplete="off"
          value={mrn}
          onChange={(e) => setMrn(e.target.value)}
        />
      </label>
      <button
        className="secondary"
        disabled={operations.busy || operations.uncertain}
      >
        Record specimen collected
      </button>
    </form>
  );
}
