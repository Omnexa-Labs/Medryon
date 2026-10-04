import { useState } from "react";
import type { Task, Visit } from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
export function FollowUp({
  visit,
  tasks,
  operations,
  ownerId,
}: {
  visit: Visit;
  tasks: Task[];
  operations: OperationRunner;
  ownerId: string;
}) {
  const [title, setTitle] = useState(""),
    [due, setDue] = useState("");
  return (
    <section className="section-rule">
      <h2>Continuing work</h2>
      <form
        className="form-column"
        onSubmit={async (e) => {
          e.preventDefault();
          const result = await operations.execute(
            `visits/${visit.id}/tasks`,
            { title, due_at: new Date(due).toISOString(), required: true },
            visit.version,
          );
          if (result) {
            setTitle("");
            setDue("");
          }
        }}
      >
        <label>
          Follow-up action
          <textarea
            required
            maxLength={2000}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label>
          Due at
          <input
            required
            type="datetime-local"
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />
        </label>
        <p>
          The follow-up remains assigned to you when the visit is completed.
        </p>
        <button
          className="primary"
          disabled={operations.busy || operations.uncertain}
        >
          Create follow-up
        </button>
      </form>
      {tasks
        .filter((t) => t.visit_id === visit.id)
        .map((t) => (
          <TaskItem
            key={t.id}
            task={t}
            operations={operations}
            owned={t.owner_id === ownerId}
          />
        ))}
    </section>
  );
}
export function TaskItem({
  task,
  operations,
  owned,
}: {
  task: Task;
  operations: OperationRunner;
  owned: boolean;
}) {
  const [evidence, setEvidence] = useState("");
  return (
    <article className="task-item">
      <h3>{task.title}</h3>
      <p>
        Due {new Date(task.due_at).toLocaleString()} · {task.status}
      </p>
      {task.status === "completed" ? (
        <p>{task.completion_evidence}</p>
      ) : owned ? (
        <form
          className="inline-form"
          onSubmit={async (e) => {
            e.preventDefault();
            await operations.execute(
              `tasks/${task.id}/complete`,
              { evidence },
              task.version,
            );
          }}
        >
          <label>
            Completion evidence
            <input
              required
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
              maxLength={4000}
            />
          </label>
          <button
            className="secondary"
            disabled={operations.busy || operations.uncertain}
          >
            Complete follow-up
          </button>
        </form>
      ) : null}
    </article>
  );
}
