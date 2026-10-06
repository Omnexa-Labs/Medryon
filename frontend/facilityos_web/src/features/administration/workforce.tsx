import type { OperationRunner } from "@/features/workspace/use-operation";
import type { Configuration, Review, Staff } from "./types";
const text = (data: FormData, key: string) => String(data.get(key) ?? "");
export function InviteForm({
  config,
  operations,
}: {
  config: Configuration;
  operations: OperationRunner;
}) {
  return (
    <form
      className="form-column admin-card"
      onSubmit={async (e) => {
        e.preventDefault();
        const element = e.currentTarget,
          form = new FormData(element);
        const result = await operations.execute("administration/members", {
          ...Object.fromEntries(form),
          expires_at: new Date(text(form, "expires_at")).toISOString(),
        });
        if (result) element.reset();
      }}
    >
      <h2>Invite staff</h2>
      <p>
        The invitation appears when the nominated account signs in. Acceptance
        does not grant clinical privileges.
      </p>
      <label>
        Platform account ID
        <input name="subject" required pattern="[0-9a-fA-F-]{36}" />
      </label>
      <label>
        Staff display name
        <input name="display_name" required maxLength={160} />
      </label>
      <label>
        Role
        <select name="role">
          {Object.keys(config.role_actions).map((r) => (
            <option value={r} key={r}>
              {r.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      </label>
      <label>
        Service
        <select name="service">
          {config.services
            .filter((s) => s.active)
            .map((s) => (
              <option key={s.id} value={s.code}>
                {s.display_name}
              </option>
            ))}
        </select>
      </label>
      <label>
        Invitation expires
        <input type="datetime-local" name="expires_at" required />
      </label>
      <button
        className="primary"
        disabled={operations.busy || operations.uncertain}
      >
        Create invitation
      </button>
    </form>
  );
}
export function StaffDetail({
  member,
  reviews,
  config,
  operations,
  onMoreReviews,
}: {
  onMoreReviews?: () => void;
  member: Staff;
  reviews: Review[];
  config: Configuration;
  operations: OperationRunner;
}) {
  const self = member.subject === config.viewer.subject,
    admin = config.viewer.role === "administrator";
  const disabled = operations.busy || operations.uncertain || self;
  const clinical = ["nurse", "clinician", "lab_technician"].includes(
    member.role,
  );
  const transitions: Record<string, string[]> = {
    invited: ["terminated"],
    active: ["leave", "suspended", "terminated"],
    leave: ["active", "suspended", "terminated"],
    suspended: ["active", "terminated"],
  };
  return (
    <section className="admin-card" key={`${member.id}:${member.version}`}>
      <h2>{member.display_name || member.subject}</h2>
      <p>
        {member.role} · {member.service} · {member.status}
      </p>
      <p>
        Credential: {member.credential_status} ·{" "}
        {member.on_duty ? "On duty" : "Off duty"}
      </p>
      {member.eligible_until ? (
        <p>
          Eligibility ends: {new Date(member.eligible_until).toLocaleString()}
        </p>
      ) : null}
      {member.duty_until ? (
        <p>Duty ends: {new Date(member.duty_until).toLocaleString()}</p>
      ) : null}
      {member.status_reason ? (
        <p>Latest reason: {member.status_reason}</p>
      ) : null}
      {self ? (
        <p>Another authorized staff member must administer your membership.</p>
      ) : null}
      {admin && transitions[member.status]?.length ? (
        <form
          className="form-column section-rule"
          onSubmit={(e) => {
            e.preventDefault();
            void operations.execute(
              `administration/members/${member.id}/status`,
              Object.fromEntries(new FormData(e.currentTarget)),
              member.version,
            );
          }}
        >
          <h3>Membership status</h3>
          <p>
            Access removal creates a service coverage item for outstanding
            responsibilities.
          </p>
          <label>
            New status
            <select name="status" disabled={disabled}>
              {transitions[member.status].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Reason
            <textarea
              name="reason"
              required
              minLength={3}
              maxLength={1000}
              disabled={disabled}
            />
          </label>
          <button className="secondary" disabled={disabled}>
            Change status
          </button>
        </form>
      ) : null}
      {admin && member.active ? (
        <>
          {clinical ? (
            <form
              className="form-column section-rule"
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                void operations.execute(
                  `administration/members/${member.id}/privileges`,
                  {
                    privileges: form.getAll("privileges"),
                    reason: text(form, "reason"),
                  },
                  member.version,
                );
              }}
            >
              <h3>Local clinical privileges</h3>
              <p>
                Privileges must be covered by approved credential evidence.
                Reducing privileges ends the current duty assignment.
              </p>
              {(config.role_actions[member.role] ?? []).map((action) => (
                <label className="check" key={action}>
                  <input
                    type="checkbox"
                    name="privileges"
                    value={action}
                    defaultChecked={member.privileges.includes(action)}
                    disabled={
                      disabled || !member.credential_actions.includes(action)
                    }
                  />
                  {action.replaceAll(".", " · ").replaceAll("_", " ")}
                </label>
              ))}
              <label>
                Reason
                <textarea
                  name="reason"
                  required
                  minLength={3}
                  disabled={disabled}
                />
              </label>
              <button className="secondary" disabled={disabled}>
                Save privileges
              </button>
            </form>
          ) : null}
          <form
            className="form-column section-rule"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget),
                on = text(form, "on_duty") === "true",
                until = text(form, "until");
              void operations.execute(
                `administration/members/${member.id}/duty`,
                {
                  on_duty: on,
                  until: on && until ? new Date(until).toISOString() : null,
                  reason: text(form, "reason"),
                },
                member.version,
              );
            }}
          >
            <h3>Duty assignment</h3>
            <label>
              Duty status
              <select name="on_duty" disabled={disabled}>
                <option value="false">Off duty</option>
                <option value="true">On duty</option>
              </select>
            </label>
            <label>
              Duty ends
              <input name="until" type="datetime-local" disabled={disabled} />
            </label>
            <label>
              Reason
              <textarea
                name="reason"
                required
                minLength={3}
                disabled={disabled}
              />
            </label>
            <button className="secondary" disabled={disabled}>
              Save duty
            </button>
          </form>
        </>
      ) : null}
      {config.viewer.role === "credential_reviewer" &&
      clinical &&
      member.active ? (
        <form
          className="form-column section-rule"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            if (
              await operations.execute(
                `administration/members/${member.id}/reviews`,
                Object.fromEntries(new FormData(form)),
                member.version,
              )
            )
              form.reset();
          }}
        >
          <h3>Independent credential review</h3>
          <p>
            Review the private evidence and the eligibility assertion issued by
            the configured credential authority.
          </p>
          <label>
            Signed eligibility assertion
            <textarea
              name="assertion"
              required
              maxLength={16000}
              disabled={disabled}
              autoComplete="off"
            />
          </label>
          <label>
            Private evidence reference
            <input
              name="evidence_reference"
              required
              maxLength={160}
              disabled={disabled}
            />
          </label>
          <label>
            Decision
            <select name="decision" disabled={disabled}>
              <option value="rejected">Rejected</option>
              <option value="approved">Approved</option>
            </select>
          </label>
          <label>
            Review reason
            <textarea
              name="reason"
              required
              minLength={3}
              disabled={disabled}
            />
          </label>
          <button className="primary" disabled={disabled}>
            Record review
          </button>
        </form>
      ) : null}
      <section className="section-rule">
        <h3>Credential review history</h3>
        {onMoreReviews ? (
          <button
            className="secondary"
            disabled={operations.busy || operations.uncertain}
            onClick={onMoreReviews}
          >
            Load more review records
          </button>
        ) : null}
        {reviews.length ? (
          reviews.map((r) => (
            <article key={r.id}>
              <strong>{r.decision}</strong>
              <p>{r.reason}</p>
              <small>
                {r.issuer} · version {r.sequence} ·{" "}
                {new Date(r.reviewed_at).toLocaleString()}
              </small>
              <p>Evidence: {r.evidence_reference}</p>
            </article>
          ))
        ) : (
          <p>No credential review recorded.</p>
        )}
      </section>
    </section>
  );
}
