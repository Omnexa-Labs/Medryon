import type { Identity } from "@/lib/types";
import { useOperation } from "@/features/workspace/use-operation";
export function MembershipOnboarding({
  identity,
  onRefresh,
  onLogout,
}: {
  identity: Identity;
  onRefresh: () => Promise<void>;
  onLogout: () => void;
}) {
  const member = identity.context!.membership,
    operations = useOperation(identity.scope, onRefresh),
    busy = operations.busy || operations.uncertain;
  return (
    <main className="signin">
      <h1>{identity.context!.label}</h1>
      <h2>
        {member.status === "invited" ? "Staff invitation" : "Staff onboarding"}
      </h2>
      <p>
        {member.display_name} · {member.role} · {member.service}
      </p>
      {member.status === "invited" ? (
        <>
          <p>
            Accept this facility membership to begin onboarding. Clinical work
            requires independent credential review, local privileges and an
            active duty assignment.
          </p>
          <div className="actions">
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                operations.execute(
                  `members/${member.id}/respond`,
                  { accept: true },
                  member.version,
                )
              }
            >
              Accept invitation
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() =>
                operations.execute(
                  `members/${member.id}/respond`,
                  { accept: false },
                  member.version,
                )
              }
            >
              Decline invitation
            </button>
          </div>
        </>
      ) : (
        <p>
          Your clinical workspace becomes available after approved credential
          review, privileges and an active duty assignment.
        </p>
      )}
      {operations.error ? <p role="alert">{operations.error}</p> : null}
      {operations.uncertain ? (
        <button disabled={operations.busy} onClick={operations.retry}>
          Retry same request
        </button>
      ) : (
        <button className="secondary" disabled={busy} onClick={onRefresh}>
          Refresh membership
        </button>
      )}
      <button className="quiet" disabled={busy} onClick={onLogout}>
        Sign out
      </button>
    </main>
  );
}
