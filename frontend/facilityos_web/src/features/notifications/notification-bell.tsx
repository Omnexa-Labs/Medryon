"use client";
import { useCallback, useEffect, useState } from "react";
import { request } from "@/lib/api";
import type { Notice } from "@/lib/types";

const messages: Record<string, (service: string) => string> = {
  escalation_opened: (s) =>
    `Overdue work was raised in ${s}. Open the service inbox.`,
  escalation_raised: (s) =>
    `Overdue work in ${s} was not acknowledged and is raised to you as service lead.`,
  escalation_unrouted: (s) =>
    `Overdue work in ${s} was not acknowledged and no service lead is available.`,
  critical_result: (s) =>
    `A critical result needs review in ${s}. Open the service inbox.`,
  result_ready: () => "A result you ordered is ready for your review.",
  specimen_rejected: () =>
    "The laboratory rejected a specimen. The order needs a new collection.",
};
interface NoticePage {
  items: Notice[];
  unread: number;
}

/** A member's own notices. They carry no patient detail, and reading one acknowledges nothing. */
export function NotificationBell({
  scope,
  intervalMs = 60000,
}: {
  scope: string;
  intervalMs?: number;
}) {
  const [page, setPage] = useState<NoticePage>({ items: [], unread: 0 }),
    [open, setOpen] = useState(false);
  const show = useCallback((value: NoticePage) => setPage(value), []);
  // A failed poll keeps the last count; the next one tries again.
  const load = useCallback(
    (signal?: AbortSignal) =>
      request<NoticePage>(
        "/api/facilityos/notifications?unread=true&limit=20",
        scope,
        { signal },
      ).then(show, () => undefined),
    [scope, show],
  );
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    const timer = setInterval(() => load(controller.signal), intervalMs);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [load, intervalMs]);
  return (
    <div className="notices">
      <button
        className="quiet"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Notices{page.unread ? ` (${page.unread})` : ""}
      </button>
      {open ? (
        <section className="notice-panel" aria-label="Notices">
          {!page.items.length ? (
            <p className="empty">No unread notices.</p>
          ) : null}
          {page.items.map((notice) => (
            <article key={notice.id}>
              <p>
                {(messages[notice.category] || (() => notice.category))(
                  notice.service,
                )}
              </p>
              <small>{new Date(notice.created_at).toLocaleString()}</small>
              <button
                className="quiet"
                onClick={() =>
                  request(
                    `/api/facilityos/notifications/${notice.id}/read`,
                    scope,
                    {
                      method: "POST",
                      headers: {
                        "Content-Type": "application/json",
                        "Idempotency-Key": crypto.randomUUID(),
                        "If-Match": String(notice.version),
                      },
                      body: "{}",
                    },
                  ).then(
                    () => load(),
                    () => load(),
                  )
                }
              >
                Mark as read
              </button>
            </article>
          ))}
        </section>
      ) : null}
    </div>
  );
}
