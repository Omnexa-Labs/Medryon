"use client";
import { useCallback, useEffect, useState } from "react";
import { request } from "@/lib/api";
import type { Identity, Page } from "@/lib/types";
import { useOperation } from "@/features/workspace/use-operation";
import { loadAdministration } from "./data";
import { ConfigurationForms } from "./configuration";
import { InviteForm, StaffDetail } from "./workforce";
import { CoverageList } from "./coverage";
import { NotificationBell } from "@/features/notifications/notification-bell";
import type {
  Configuration,
  Coverage,
  EscalationSummary,
  Review,
  Staff,
} from "./types";
export function Administration({
  identity,
  onLogout,
  onDemoChange,
}: {
  identity: Identity;
  onLogout: () => void;
  onDemoChange?: (actor: string) => void;
}) {
  const [config, setConfig] = useState<Configuration | null>(null),
    [members, setMembers] = useState<Page<Staff>>({
      items: [],
      next_cursor: null,
    }),
    [coverage, setCoverage] = useState<Page<Coverage>>({
      items: [],
      next_cursor: null,
    }),
    [detail, setDetail] = useState<{
      member: Staff;
      reviews: Review[];
      reviews_next_cursor?: string | null;
    } | null>(null),
    [escalations, setEscalations] = useState<EscalationSummary[]>([]),
    [timersRunning, setTimersRunning] = useState(true),
    [selected, setSelected] = useState<string | null>(null),
    [tab, setTab] = useState("Staff"),
    [error, setError] = useState("");
  const apply = useCallback(
    (data: Awaited<ReturnType<typeof loadAdministration>>) => {
      setConfig(data.configuration);
      setMembers(data.staff);
      setCoverage(data.cases);
      setDetail(data.member);
      setEscalations(data.escalations.items);
      setTimersRunning(data.escalations.timers?.running ?? true);
      setError("");
    },
    [],
  );
  const clear = useCallback(() => {
    setConfig(null);
    setMembers({ items: [], next_cursor: null });
    setCoverage({ items: [], next_cursor: null });
    setDetail(null);
    setEscalations([]);
  }, []);
  const load = useCallback(async () => {
    try {
      apply(await loadAdministration(identity.scope, selected));
    } catch (error) {
      clear();
      throw error;
    }
  }, [identity.scope, selected, apply, clear]);
  useEffect(() => {
    const controller = new AbortController();
    loadAdministration(identity.scope, selected, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) apply(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          clear();
          setError(e.message);
        }
      });
    return () => controller.abort();
  }, [identity.scope, selected, apply, clear]);
  const operations = useOperation(identity.scope, load),
    busy = operations.busy || operations.uncertain;
  const admin = identity.context!.membership.role === "administrator";
  return (
    <div className="app-shell">
      <header className="topbar">
        <strong className="brand">MedAPP FacilityOS</strong>
        <span className="facility-name">
          {config?.facility.display_name ?? identity.context!.label}
        </span>
        <div className="session-controls">
          {identity.demo && onDemoChange ? (
            <select
              aria-label="Demonstration role"
              disabled={busy}
              value={identity.context!.membership.role}
              onChange={(e) => onDemoChange(e.target.value)}
            >
              <option value="administrator">Administrator</option>
              <option value="credential_reviewer">Credential reviewer</option>
              <option value="clinician">Clinician</option>
            </select>
          ) : null}
          <NotificationBell scope={identity.scope} />
          <button className="quiet" disabled={busy} onClick={onLogout}>
            Sign out
          </button>
        </div>
      </header>
      <div className="workspace-body">
        <nav className="sidebar" aria-label="Administration navigation">
          {["Staff", ...(admin ? ["Facility setup"] : []), "Coverage"].map(
            (v) => (
              <button
                className={tab === v ? "selected" : ""}
                key={v}
                disabled={busy}
                onClick={() => setTab(v)}
              >
                {v}
              </button>
            ),
          )}
        </nav>
        <main className="admin-main">
          <h1>{admin ? "Facility administration" : "Credential review"}</h1>
          {config ? (
            tab === "Facility setup" ? (
              <ConfigurationForms
                data={config}
                operations={operations}
                staff={members.items}
              />
            ) : tab === "Coverage" ? (
              <>
                <section className="section-rule">
                  <h2>Overdue work raised to services</h2>
                  {!timersRunning ? (
                    <p className="chart-warning" role="alert">
                      The FacilityOS worker is not running. Duty expiry and
                      escalation of overdue work have stopped. Ask the operator
                      to restart it.
                    </p>
                  ) : null}
                  <p>
                    Counts only. Staff of each service see and acknowledge the
                    items in their service inbox.
                  </p>
                  {escalations.length ? (
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Service</th>
                            <th>Open</th>
                            <th>Not yet acknowledged</th>
                            <th>Raised further</th>
                            <th>Raised with no lead available</th>
                            <th>Longest overdue since</th>
                          </tr>
                        </thead>
                        <tbody>
                          {escalations.map((e) => (
                            <tr key={e.service}>
                              <td>{e.service}</td>
                              <td>{e.open}</td>
                              <td>{e.unacknowledged}</td>
                              <td>{e.raised ?? 0}</td>
                              <td>{e.unrouted ?? 0}</td>
                              <td>
                                {new Date(e.oldest_due_at).toLocaleString()}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p>No open escalations.</p>
                  )}
                </section>
                <CoverageList
                  items={coverage.items}
                  canAccept={false}
                  operations={operations}
                />
                {coverage.next_cursor ? (
                  <button
                    className="secondary"
                    onClick={() =>
                      request<Page<Coverage>>(
                        `/api/facilityos/coverage?after=${coverage.next_cursor}`,
                        identity.scope,
                      )
                        .then((page) =>
                          setCoverage((current) => ({
                            ...page,
                            items: [...current.items, ...page.items],
                          })),
                        )
                        .catch((e) => setError(e.message))
                    }
                  >
                    Load more coverage
                  </button>
                ) : null}
              </>
            ) : (
              <div className="admin-grid">
                <section className="admin-card">
                  <h2>Staff directory</h2>
                  {members.items.map((member) => (
                    <button
                      className={`staff-row ${selected === member.id ? "selected" : ""}`}
                      disabled={busy}
                      key={member.id}
                      onClick={() => setSelected(member.id)}
                    >
                      <strong>{member.display_name || member.subject}</strong>
                      <span>
                        {member.role} · {member.service}
                      </span>
                      <small>
                        {member.status} ·{" "}
                        {member.on_duty ? "On duty" : "Off duty"}
                      </small>
                    </button>
                  ))}
                  {members.next_cursor ? (
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() =>
                        request<Page<Staff>>(
                          `/api/facilityos/administration/members?after=${members.next_cursor}`,
                          identity.scope,
                        )
                          .then((page) =>
                            setMembers((current) => ({
                              ...page,
                              items: [...current.items, ...page.items],
                            })),
                          )
                          .catch((e) => setError(e.message))
                      }
                    >
                      Load more staff
                    </button>
                  ) : null}
                </section>
                {detail ? (
                  <StaffDetail
                    key={`${detail.member.id}:${detail.member.version}`}
                    member={detail.member}
                    reviews={detail.reviews}
                    onMoreReviews={
                      detail.reviews_next_cursor
                        ? () =>
                            request<{
                              member: Staff;
                              reviews: Review[];
                              reviews_next_cursor: string | null;
                            }>(
                              `/api/facilityos/administration/members/${detail.member.id}?after=${detail.reviews_next_cursor}`,
                              identity.scope,
                            )
                              .then((page) =>
                                setDetail((current) =>
                                  current &&
                                  current.member.id === page.member.id
                                    ? {
                                        ...page,
                                        reviews: [
                                          ...current.reviews,
                                          ...page.reviews,
                                        ],
                                      }
                                    : current,
                                ),
                              )
                              .catch((e) => setError(e.message))
                        : undefined
                    }
                    config={config}
                    operations={operations}
                  />
                ) : (
                  <section className="admin-card">
                    <p>Select a staff member to review their membership.</p>
                  </section>
                )}
                {admin ? (
                  <InviteForm config={config} operations={operations} />
                ) : null}
              </div>
            )
          ) : (
            <p>Loading administration…</p>
          )}
        </main>
      </div>
      {error || operations.error ? (
        <div role="alert" className="error-banner">
          <p>{operations.error || error}</p>
          <button
            className="secondary"
            disabled={operations.busy}
            onClick={() =>
              operations.uncertain
                ? operations.retry()
                : load().catch((e) => setError(e.message))
            }
          >
            {operations.uncertain
              ? "Retry same request"
              : "Reload administration"}
          </button>
        </div>
      ) : null}
      {identity.demo ? (
        <footer>Synthetic demonstration · No patient data</footer>
      ) : null}
    </div>
  );
}
