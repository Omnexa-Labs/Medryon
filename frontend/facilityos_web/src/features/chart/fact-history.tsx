import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import type { Page } from "@/lib/types";
import { type ChartFact, type Section, readable } from "./types";

export function FactEvidence({ fact }: { fact: ChartFact }) {
  return (
    <>
      {fact.origin_mrn ? (
        <p className="chart-warning">
          Recorded on record {fact.origin_mrn} of the same person. Correct it
          from a visit on that record.
        </p>
      ) : null}
      <p>
        {readable(fact.status)} · {readable(fact.certainty)}
        {fact.classification ? ` · ${readable(fact.classification)}` : ""}
      </p>
      {fact.reaction ? (
        <p>
          Reaction: {fact.reaction} · Severity: {fact.severity}
        </p>
      ) : null}
      {fact.dose ? (
        <p>
          Reported use: {fact.dose} · {fact.route} · {fact.frequency}
        </p>
      ) : null}
      {fact.detail ? (
        <p>
          {readable(fact.category ?? "")}: {fact.detail}
        </p>
      ) : null}
      <p>
        Source: {readable(fact.source)} — {fact.source_detail}
      </p>
      <small>
        Effective {new Date(fact.effective_at).toLocaleString()} · Recorded{" "}
        {new Date(fact.recorded_at).toLocaleString()} by {fact.performer_name} (
        {fact.performer_role})
      </small>
      {fact.correction_reason ? (
        <p>Correction: {fact.correction_reason}</p>
      ) : null}
      {fact.code ? (
        <p>
          Unvalidated code: {fact.code_system} · {fact.code} ·{" "}
          {fact.code_version}
        </p>
      ) : null}
    </>
  );
}

export function FactHistory({
  fact,
  section,
  scope,
}: {
  fact: ChartFact;
  section: Section;
  scope: string;
}) {
  const [page, setPage] = useState<Page<ChartFact> | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    request<Page<ChartFact>>(
      `/api/facilityos/chart-facts/${section}/${fact.id}/history`,
      scope,
      { signal: controller.signal },
    )
      .then(setPage)
      .catch((e) => {
        if (!controller.signal.aborted) {
          setPage(null);
          setError(
            e instanceof Error ? e.message : "History could not be loaded.",
          );
        }
      });
    return () => controller.abort();
  }, [fact.id, scope, section]);
  return (
    <section className="chart-history" aria-label="Correction history">
      <h4>Correction history</h4>
      {error ? (
        <p role="alert">{error}</p>
      ) : !page ? (
        <p>Loading authorized history…</p>
      ) : null}
      {page?.items.map((r) => (
        <article key={r.id}>
          <h4>
            Revision {r.revision} · {r.label}
          </h4>
          <FactEvidence fact={r} />
        </article>
      ))}
      {page?.next_cursor ? (
        <button
          className="secondary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              const next = await request<Page<ChartFact>>(
                `/api/facilityos/chart-facts/${section}/${fact.id}/history?after=${page.next_cursor}`,
                scope,
              );
              setPage({
                items: [...page.items, ...next.items],
                next_cursor: next.next_cursor,
              });
            } catch (e) {
              setPage(null);
              setError(
                e instanceof Error ? e.message : "History could not be loaded.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          More revisions
        </button>
      ) : null}
    </section>
  );
}
