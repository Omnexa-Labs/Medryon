import { useState } from "react";
import type {
  Draft,
  Encounter,
  Intent,
  Patient,
  SignedNote,
} from "@/lib/types";
import type { OperationRunner } from "@/features/workspace/use-operation";
export function Documentation({
  patient,
  encounter,
  draft,
  signed,
  operations,
  onFollowup,
  canAuthor = false,
  authorLabel,
}: {
  patient: Patient;
  encounter: Encounter;
  draft: Draft | null;
  signed: SignedNote[];
  operations: OperationRunner;
  onFollowup: () => void;
  canAuthor?: boolean;
  authorLabel?: string;
}) {
  const [content, setContent] = useState(draft?.content || ""),
    [frozen, setFrozen] = useState<{ intent: Intent; content: string } | null>(
      null,
    ),
    [confirmed, setConfirmed] = useState(false),
    [amends, setAmends] = useState<string | null>(null);
  async function save(): Promise<Draft | null> {
    if (!canAuthor) return null;
    const result = draft
      ? await operations.execute<Draft>(
          `notes/${draft.id}`,
          { content },
          draft.version,
          "PATCH",
        )
      : await operations.execute<Draft>(
          `encounters/${encounter.id}/notes`,
          { content, amends_id: amends },
          encounter.version,
        );
    return result?.resource || null;
  }
  async function review() {
    if (!canAuthor) return;
    const current = draft && content === draft.content ? draft : await save();
    if (!current) return;
    const result = await operations.execute<Intent>(
      `notes/${current.id}/sign-intents`,
      {},
      current.version,
    );
    if (result) {
      setFrozen({ intent: result.resource, content: current.content });
      setConfirmed(false);
    }
  }
  const disabled = operations.busy || operations.uncertain;
  return (
    <section className="section-rule">
      <h2>Clinical documentation</h2>
      {!canAuthor && (
        <p>
          Signed history from {authorLabel || "the original author"}. Start your
          own encounter to record new documentation; the original evidence is
          retained.
        </p>
      )}
      {signed
        .filter((n) => n.encounter_id === encounter.id)
        .map((n) => (
          <article className="signed-note" key={n.id}>
            <h3>{n.amends_id ? "Signed amendment" : "Signed note"}</h3>
            <p className="preserve">{n.content}</p>
            <small>
              {new Date(n.signed_at).toLocaleString()} · Institutional
              attestation
            </small>
            {canAuthor && !draft && !amends ? (
              <button
                className="quiet"
                disabled={disabled}
                onClick={() => {
                  setAmends(n.id);
                  setContent("");
                }}
              >
                Create amendment
              </button>
            ) : null}
          </article>
        ))}
      {canAuthor && (encounter.status === "in_progress" || draft || amends) ? (
        <div className="documentation-grid">
          <div>
            <label>
              Encounter note
              <textarea
                disabled={disabled}
                rows={5}
                value={content}
                maxLength={32000}
                onChange={(e) => {
                  setContent(e.target.value);
                  setFrozen(null);
                }}
              />
            </label>
            <div className="actions">
              <button
                className="primary"
                disabled={disabled || !content.trim()}
                onClick={save}
              >
                Save draft
              </button>
              <button
                className="secondary"
                disabled={disabled || !content.trim()}
                onClick={review}
              >
                Review and sign
              </button>
            </div>
          </div>
          <aside className="continuing-work">
            <h3>Continuing work</h3>
            <button
              className="primary"
              disabled={disabled}
              onClick={onFollowup}
            >
              Create follow-up
            </button>
          </aside>
        </div>
      ) : null}
      {canAuthor && frozen && draft ? (
        <div
          className="review-panel"
          role="region"
          aria-label="Professional signing review"
        >
          <h3>Review exact content</h3>
          <p>
            {patient.display_name} · {patient.mrn}
          </p>
          <pre>{frozen.content}</pre>
          <p>
            Institutional attestation. This does not assert a personal-key legal
            signature.
          </p>
          <label className="check">
            <input
              type="checkbox"
              disabled={disabled}
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            I have reviewed this exact content and confirm it professionally.
          </label>
          <div className="actions">
            <button
              className="primary"
              disabled={disabled || !confirmed}
              onClick={async () => {
                const result = await operations.execute(
                  `sign-intents/${frozen.intent.id}/finalize`,
                  {
                    challenge: frozen.intent.challenge,
                    professional_confirmation: true,
                  },
                  frozen.intent.version,
                );
                if (result) {
                  setFrozen(null);
                  setAmends(null);
                  setContent("");
                }
              }}
            >
              Confirm and sign
            </button>
            <button
              className="secondary"
              disabled={disabled}
              onClick={() => setFrozen(null)}
            >
              Cancel review
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
