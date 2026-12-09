import React, { useState } from "react";
import {
  Button,
  Badge,
  PageTitle,
  Search,
  Details,
  Field,
  Dialog,
} from "./ui.jsx";
import {
  staff,
  functions,
  requiredReadiness,
  activeAppointments,
  reviewDate,
} from "./organization.mjs";
const member = (id) =>
  staff.find((p) => p.id === id)?.name || "Unknown workforce member";
export function Institution({ go, institution, onConfigurations }) {
  return (
    <>
      <PageTitle
        title="Institution overview"
        subtitle={`${institution.name} · ${institution.description}`}
      >
        <Button variant="primary" onClick={() => go("WF04")}>
          Review service readiness
        </Button>
      </PageTitle>
      <div className="setup-summary">
        <div>
          <strong>{institution.departments.length}</strong>
          <span>Locally configured departments</span>
        </div>
        <div>
          <strong>{institution.services.length}</strong>
          <span>Configured services</span>
        </div>
        <div>
          <strong>{institution.assignments.length}</strong>
          <span>Staff appointments</span>
        </div>
      </div>
      <section>
        <h2>Institution structure</h2>
        <p>
          Departments organise accountable teams. Services describe the work
          provided. Profession, specialty and physical location remain separate.
        </p>
        <div className="institution-tree">
          {[
            ...institution.departments.map((d) => [
              d.name,
              institution.services.filter((s) => s.departmentId === d.id),
            ]),
            [
              "Combined / directly managed services",
              institution.services.filter((s) => !s.departmentId),
            ],
          ]
            .filter(([_, ss]) => ss.length)
            .map(([name, ss]) => (
              <div key={name}>
                <strong>{name}</strong>
                <div>
                  {ss.map((s) => (
                    <p key={s.id}>
                      {s.name}{" "}
                      <span className="field-hint">
                        · {s.delivery} · {s.status}
                      </span>
                    </p>
                  ))}
                </div>
              </div>
            ))}
        </div>
      </section>
      <div className="inline-actions">
        <Button onClick={() => go("WF05")}>Manage staff appointments</Button>
        <Button onClick={onConfigurations}>
          Review institution configurations
        </Button>
      </div>
      <section>
        <h2>Configuration history</h2>
        <p>
          {institution.history.length
            ? `${institution.history.length} synthetic configuration / workforce decisions retained.`
            : "No new changes in this review scenario."}
        </p>
      </section>
    </>
  );
}
export function Services({ go, institution, orgChange }) {
  const [selected, setSelected] = useState(
    institution.services.find((s) => s.name === "Laboratory services")?.id ||
      institution.services[0]?.id,
  );
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All services");
  const [dialog, setDialog] = useState(null);
  const [values, setValues] = useState({});
  const [reason, setReason] = useState("");
  const [checks, setChecks] = useState({});
  const visible = institution.services.filter(
    (s) =>
      [s.name, s.department, s.owner, s.delivery]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()) &&
      (filter === "All services" ||
        (filter === "Needs review"
          ? s.draft
          : filter === "Not offered"
            ? s.status === "Not offered"
            : s.status === "Unavailable")),
  );
  const svc = visible.find((s) => s.id === selected) || visible[0];
  const openEdit = (create) => {
    setValues(
      create
        ? {
            name: "",
            departmentId: "",
            delivery: "On site",
            owner: "",
            provider: "",
            reason: "",
          }
        : {
            ...(svc.draft || svc),
            departmentId: svc.departmentId || "",
            reason: svc.draft?.reason || "",
          },
    );
    setDialog(create ? "new" : "edit");
  };
  const save = () => {
    if (
      orgChange({
        type: "SERVICE_DRAFT",
        actor: "administrator",
        id: dialog === "new" ? null : svc.id,
        values,
      })
    ) {
      if (dialog === "new") {
        setSelected(`${institution.id}-svc-${institution.services.length + 1}`);
        setQuery("");
        setFilter("All services");
      }
      setDialog(null);
    }
  };
  return (
    <>
      <PageTitle
        title="Departments & services"
        subtitle="Keep live arrangements in place while proposed changes are reviewed."
      >
        <Button
          onClick={() => {
            setValues({ name: "", owner: "" });
            setDialog("department");
          }}
        >
          Add department
        </Button>
        <Button variant="primary" onClick={() => openEdit(true)}>
          Add service
        </Button>
      </PageTitle>
      <div className="service-layout">
        <div>
          <div className="list-tools">
            <div className="segments">
              {[
                "All services",
                "Needs review",
                "Unavailable",
                "Not offered",
              ].map((x) => (
                <button
                  key={x}
                  className={filter === x ? "active" : ""}
                  aria-pressed={filter === x}
                  onClick={() => setFilter(x)}
                >
                  {x}
                </button>
              ))}
            </div>
            <Search
              value={query}
              onChange={setQuery}
              placeholder="Find a service"
            />
          </div>
          <div className="table-wrap">
            <table className="service-table">
              <thead>
                <tr>
                  {[
                    "Service / accountable unit",
                    "Delivery",
                    "Current state",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((s) => (
                  <tr key={s.id} className={s.id === svc?.id ? "selected" : ""}>
                    <td>
                      <button
                        className="row-link"
                        onClick={() => setSelected(s.id)}
                      >
                        {s.name}
                      </button>
                      <small>
                        {s.department || "Combined / directly managed service"}
                      </small>
                    </td>
                    <td>{s.delivery}</td>
                    <td>
                      <Badge>{s.status}</Badge>
                      {s.draft && <small>Change awaiting review</small>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!visible.length && (
              <p className="empty">
                No services match this filter. Change the search or service
                state.
              </p>
            )}
          </div>
        </div>
        {svc && (
          <aside className="detail-rail">
            <h2>{svc.name}</h2>
            <Badge>{svc.status}</Badge>
            <Details
              rows={[
                ["Active version", svc.version || "Not activated"],
                ["Accountable owner", svc.owner],
                [
                  "Owning unit",
                  svc.department || "Combined / directly managed",
                ],
                ["Delivery", svc.delivery],
                ...(svc.provider ? [["Receiving provider", svc.provider]] : []),
                ["Unresolved duties", String(svc.openWork)],
              ]}
            />
            {svc.draft && (
              <div className="proposed-change">
                <h3>Proposed version {svc.draft.proposedVersion}</h3>
                <p>
                  {svc.draft.name} · {svc.draft.delivery}
                </p>
                <p>Proposed owner: {svc.draft.owner}</p>
                <p>Reason: {svc.draft.reason}</p>
                <Button
                  onClick={() => {
                    setChecks({});
                    setReason("");
                    setDialog("review");
                  }}
                >
                  Review proposed configuration
                </Button>
              </div>
            )}
            <Button onClick={() => openEdit(false)}>Edit configuration</Button>
            <Button variant="text" onClick={() => go("WF05")}>
              Review appointments
            </Button>
            <Button
              variant="text"
              disabled={svc.status !== "Active"}
              onClick={() => {
                setReason("");
                setDialog("suspend");
              }}
            >
              Change service availability
            </Button>
            <h3>Decision history</h3>
            <p>
              {svc.history.length
                ? `${svc.history.length} prior configuration / decision record(s) retained.`
                : "No configuration changes recorded."}
            </p>
            <ReviewHistory entries={svc.history} />
          </aside>
        )}
      </div>
      {["new", "edit"].includes(dialog) && (
        <Dialog
          title={
            dialog === "new" ? "Add service" : "Propose configuration change"
          }
          onClose={() => setDialog(null)}
        >
          <Field label="Service name">
            <input
              value={values.name}
              onChange={(e) => setValues({ ...values, name: e.target.value })}
            />
          </Field>
          <Field label="Accountable department / unit">
            <select
              value={values.departmentId}
              onChange={(e) =>
                setValues({ ...values, departmentId: e.target.value })
              }
            >
              <option value="">Combined / directly managed service</option>
              {institution.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Delivery arrangement">
            <select
              value={values.delivery}
              onChange={(e) =>
                setValues({ ...values, delivery: e.target.value })
              }
            >
              {[
                "On site",
                "Network partner",
                "External provider",
                "Unavailable",
                "Not offered",
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </Field>
          {["Network partner", "External provider"].includes(
            values.delivery,
          ) && (
            <Field label="Receiving provider or network service">
              <input
                value={values.provider || ""}
                onChange={(e) =>
                  setValues({ ...values, provider: e.target.value })
                }
              />
            </Field>
          )}
          <Field label="Accountable owner">
            <input
              value={values.owner}
              onChange={(e) => setValues({ ...values, owner: e.target.value })}
            />
          </Field>
          <Field label="Change reason">
            <textarea
              rows={2}
              value={values.reason}
              onChange={(e) => setValues({ ...values, reason: e.target.value })}
            />
          </Field>
          <p className="field-hint">
            Saving retains the active version. A proposed change needs its own
            readiness review.
          </p>
          <Button variant="primary" onClick={save}>
            Save configuration draft
          </Button>
        </Dialog>
      )}
      {dialog === "department" && (
        <Dialog
          title="Add accountable department"
          onClose={() => setDialog(null)}
        >
          <Field label="Department name">
            <input
              value={values.name}
              onChange={(e) => setValues({ ...values, name: e.target.value })}
            />
          </Field>
          <Field label="Department owner">
            <input
              value={values.owner}
              onChange={(e) => setValues({ ...values, owner: e.target.value })}
            />
          </Field>
          <p>
            A department does not activate services or grant professional
            privileges.
          </p>
          <Button
            variant="primary"
            onClick={() => {
              if (
                orgChange({
                  type: "DEPARTMENT_CREATE",
                  actor: "administrator",
                  ...values,
                })
              )
                setDialog(null);
            }}
          >
            Save department
          </Button>
        </Dialog>
      )}
      {dialog === "review" && (
        <Dialog
          title="Separate service-readiness review"
          onClose={() => setDialog(null)}
        >
          <p>Reviewer preview · Morgan Reed · Delegated service readiness</p>
          <Details
            rows={[
              ["Current version", String(svc.version)],
              ["Proposed delivery", svc.draft.delivery],
              ["Change reason", svc.draft.reason],
            ]}
          />
          {requiredReadiness(svc.draft).map((k) => (
            <label className="checkbox" key={k}>
              <input
                type="checkbox"
                checked={!!checks[k]}
                onChange={(e) =>
                  setChecks({ ...checks, [k]: e.target.checked })
                }
              />
              {
                {
                  workforce: "Assigned staffing and action scopes reviewed",
                  resources: "Resource and capacity prerequisites reviewed",
                  continuity:
                    "Pending work, escalation and follow-up ownership reviewed",
                  agreement:
                    "Provider agreement and named receiving service reviewed",
                }[k]
              }
            </label>
          ))}
          <Field label="Service review reason">
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <div className="inline-actions">
            <Button
              onClick={() => {
                if (
                  orgChange({
                    type: "SERVICE_REVIEW",
                    actor: "service-reviewer",
                    id: svc.id,
                    reason,
                    approve: false,
                  })
                )
                  setDialog(null);
              }}
            >
              Return for revision
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                if (
                  orgChange({
                    type: "SERVICE_REVIEW",
                    actor: "service-reviewer",
                    id: svc.id,
                    reason,
                    approve: true,
                    checks,
                  })
                )
                  setDialog(null);
              }}
            >
              Record configuration approval
            </Button>
          </div>
        </Dialog>
      )}
      {dialog === "suspend" && (
        <Dialog
          title="Change service availability"
          onClose={() => setDialog(null)}
        >
          <p>
            {svc.openWork
              ? `${svc.openWork} unresolved duties must retain their owners until accepted handover. Suspension is blocked.`
              : "Existing history and appointments will be retained. Unavailable services do not accept new local work."}
          </p>
          <Field label="Availability change reason">
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <Button
            variant="primary"
            onClick={() => {
              if (
                orgChange({
                  type: "SERVICE_SUSPEND",
                  actor: "administrator",
                  id: svc.id,
                  reason,
                })
              )
                setDialog(null);
            }}
          >
            Mark temporarily unavailable
          </Button>
        </Dialog>
      )}
    </>
  );
}
export function Appointments({
  go,
  institution,
  orgChange,
  previewStaff,
  selectAssignment,
}) {
  const [dialog, setDialog] = useState(null);
  const [selected, setSelected] = useState(institution.assignments[0]?.id);
  const [values, setValues] = useState({});
  const [reason, setReason] = useState("");
  const [editingAssignment, setEditingAssignment] = useState(null);
  const a = institution.assignments.find((a) => a.id === selected);
  const service = (id) => institution.services.find((s) => s.id === id);
  const local = institution.services.filter(
    (s) => s.status === "Active" && s.delivery === "On site",
  );
  const propose = () => {
    setEditingAssignment(null);
    setValues({
      staffId: "new",
      serviceId: local[0]?.id || "",
      function: "Service coordination",
      start: reviewDate,
      end: "2026-12-31",
      scope: "",
      supervisor: "",
      reason: "",
    });
    setDialog("add");
  };
  return (
    <>
      <PageTitle
        title="Staff appointments"
        subtitle="A working appointment, its professional function and its privileges are separate."
      >
        <Button variant="primary" onClick={propose}>
          Add department assignment
        </Button>
      </PageTitle>
      <div className="two-column">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {[
                  "Staff member / workspace",
                  "Function / validity",
                  "Appointment",
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {institution.assignments.map((x) => (
                <tr key={x.id} className={x.id === a?.id ? "selected" : ""}>
                  <td>
                    <button
                      className="row-link"
                      onClick={() => setSelected(x.id)}
                    >
                      {member(x.staffId)}
                    </button>
                    <small>{service(x.serviceId)?.name}</small>
                  </td>
                  <td>
                    {x.function}
                    <small>
                      {x.start} to {x.end}
                    </small>
                  </td>
                  <td>
                    <Badge>{x.status}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!institution.assignments.length && (
            <p className="empty">
              No staff appointments configured. Add a scoped appointment when
              staffing is agreed.
            </p>
          )}
        </div>
        <aside className="detail-rail">
          {a ? (
            <>
              <h2>{member(a.staffId)}</h2>
              <Details
                rows={[
                  ["Workspace", service(a.serviceId)?.name],
                  ["Function", a.function],
                  ["Duty scope", a.scope],
                  ["Validity", `${a.start} to ${a.end}`],
                  [
                    "Professional decision",
                    a.privilege
                      ? `${a.privilege.decision} · ${a.privilege.action}`
                      : "No action-specific decision recorded",
                  ],
                  ["Open duties", String(a.openWork)],
                ]}
              />
              {a.status === "Draft" && (
                <Button
                  onClick={() => {
                    setReason("");
                    setDialog("review");
                  }}
                >
                  Review workforce appointment
                </Button>
              )}
              {["Draft", "Returned"].includes(a.status) && (
                <Button
                  onClick={() => {
                    setEditingAssignment(a.id);
                    setValues({ ...a, supervisor: a.supervisor || "" });
                    setDialog("add");
                  }}
                >
                  Revise assignment proposal
                </Button>
              )}
              <Button
                onClick={() => {
                  selectAssignment(a.id);
                  go("WF06");
                }}
              >
                Request professional review
              </Button>
              <Button onClick={() => previewStaff(a.staffId)}>
                Preview staff entry
              </Button>
              <Button
                variant="text"
                disabled={a.status === "Ended"}
                onClick={() => {
                  setReason("");
                  setDialog("end");
                }}
              >
                End appointment
              </Button>
              <ReviewHistory entries={a.history} />
              <p className="field-hint">
                Professional evidence and patient/service relationships are
                evaluated separately. Assignment alone grants no clinical
                action.
              </p>
            </>
          ) : (
            <p>Select an appointment to review its scope and validity.</p>
          )}
        </aside>
      </div>
      <section>
        <h2>Other workforce members</h2>
        <div className="staff-entry-options">
          {staff.map((p) => (
            <Button key={p.id} onClick={() => previewStaff(p.id)}>
              {p.name}
              <small>
                {activeAppointments(institution, p.id).length} active
                workspace(s)
              </small>
            </Button>
          ))}
        </div>
      </section>
      {dialog === "add" && (
        <Dialog title="Draft staff assignment" onClose={() => setDialog(null)}>
          <Field label="Workforce member">
            <select
              value={values.staffId}
              onChange={(e) =>
                setValues({ ...values, staffId: e.target.value })
              }
            >
              {staff.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.profession}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Department or service">
            <select
              value={values.serviceId}
              onChange={(e) =>
                setValues({ ...values, serviceId: e.target.value })
              }
            >
              {local.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Professional function">
            <select
              value={values.function}
              onChange={(e) =>
                setValues({ ...values, function: e.target.value })
              }
            >
              {functions.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </Field>
          <div className="date-fields">
            <Field label="Valid from">
              <input
                type="date"
                value={values.start}
                onChange={(e) =>
                  setValues({ ...values, start: e.target.value })
                }
              />
            </Field>
            <Field label="Valid until">
              <input
                type="date"
                value={values.end}
                onChange={(e) => setValues({ ...values, end: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Duty scope">
            <textarea
              rows={2}
              value={values.scope}
              onChange={(e) => setValues({ ...values, scope: e.target.value })}
            />
          </Field>
          {values.function === "Supervised contribution" && (
            <Field label="Named supervisor">
              <input
                value={values.supervisor}
                onChange={(e) =>
                  setValues({ ...values, supervisor: e.target.value })
                }
              />
            </Field>
          )}
          <Field label="Assignment reason">
            <textarea
              rows={2}
              value={values.reason}
              onChange={(e) => setValues({ ...values, reason: e.target.value })}
            />
          </Field>
          <Button
            variant="primary"
            onClick={() => {
              if (
                orgChange({
                  type: "ASSIGNMENT_DRAFT",
                  actor: "workforce",
                  id: editingAssignment,
                  values,
                })
              ) {
                setSelected(
                  editingAssignment ||
                    `${institution.id}-appt-${institution.assignments.length + 1}`,
                );
                setDialog(null);
              }
            }}
          >
            Save assignment draft
          </Button>
        </Dialog>
      )}
      {dialog === "review" && (
        <Dialog
          title="Separate workforce review"
          onClose={() => setDialog(null)}
        >
          <p>Reviewer preview · Avery Quinn · Workforce approval</p>
          <p>
            {member(a.staffId)} · {service(a.serviceId)?.name} · {a.function}
          </p>
          <Field label="Workforce review reason">
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <Button
            onClick={() => {
              if (
                orgChange({
                  type: "ASSIGNMENT_REVIEW",
                  actor: "assignment-reviewer",
                  id: a.id,
                  approve: false,
                  reason,
                })
              )
                setDialog(null);
            }}
          >
            Return assignment for revision
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              if (
                orgChange({
                  type: "ASSIGNMENT_REVIEW",
                  actor: "assignment-reviewer",
                  id: a.id,
                  approve: true,
                  reason,
                })
              )
                setDialog(null);
            }}
          >
            Record appointment approval
          </Button>
          <p className="field-hint">
            This records a synthetic appointment decision, not clinical
            eligibility or privileges.
          </p>
        </Dialog>
      )}
      {dialog === "end" && (
        <Dialog
          title="End appointment with continuity"
          onClose={() => setDialog(null)}
        >
          <p>
            {a.openWork
              ? `${a.openWork} unresolved duties prevent ending this appointment. The original owner is retained.`
              : "The appointment and decision history remain visible after its end."}
          </p>
          <Field label="Appointment end reason">
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <Button
            variant="primary"
            onClick={() => {
              if (
                orgChange({
                  type: "ASSIGNMENT_END",
                  actor: "workforce",
                  id: a.id,
                  reason,
                })
              )
                setDialog(null);
            }}
          >
            Record appointment end
          </Button>
        </Dialog>
      )}
    </>
  );
}
export function AuthorityReview({
  institution,
  orgChange,
  selectedAssignment,
  selectAssignment,
  go,
}) {
  const eligible = institution.assignments.filter(
    (a) => a.status === "Approved",
  );
  const a = eligible.find((a) => a.id === selectedAssignment) || eligible[0];
  const [action, setAction] = useState("");
  const [evidence, setEvidence] = useState("");
  const [reason, setReason] = useState("");
  const [until, setUntil] = useState("2026-12-31");
  const [decision, setDecision] = useState("Request evidence");
  const [conditions, setConditions] = useState("");
  return (
    <>
      <PageTitle
        title="Professional authority review"
        subtitle="Separate designated reviewer · Dr Riley Park · Synthetic review only"
      />
      <section className="reading-width">
        {a ? (
          <>
            <Field label="Approved appointment to review">
              <select
                value={a.id}
                onChange={(e) => selectAssignment(e.target.value)}
              >
                {eligible.map((x) => (
                  <option key={x.id} value={x.id}>
                    {member(x.staffId)} ·{" "}
                    {
                      institution.services.find((s) => s.id === x.serviceId)
                        ?.name
                    }{" "}
                    · {x.function}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Action-specific scope">
              <input
                value={action}
                onChange={(e) => setAction(e.target.value)}
                placeholder="Describe the exact action being reviewed"
              />
            </Field>
            <Field label="Professional evidence reference">
              <input
                value={evidence}
                onChange={(e) => setEvidence(e.target.value)}
                placeholder="Synthetic evidence only"
              />
            </Field>
            <Field label="Decision">
              <select
                value={decision}
                onChange={(e) => setDecision(e.target.value)}
              >
                {["Request evidence", "Approve with conditions", "Decline"].map(
                  (x) => (
                    <option key={x}>{x}</option>
                  ),
                )}
              </select>
            </Field>
            <Field label="Conditions / supervision">
              <textarea
                rows={2}
                value={conditions}
                onChange={(e) => setConditions(e.target.value)}
              />
            </Field>
            <Field label="Decision valid until">
              <input
                type="date"
                value={until}
                onChange={(e) => setUntil(e.target.value)}
              />
            </Field>
            <Field label="Professional decision reason">
              <textarea
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
            <Button
              variant="primary"
              onClick={() =>
                orgChange({
                  type: "PRIVILEGE_REVIEW",
                  actor: "professional-reviewer",
                  id: a.id,
                  action,
                  evidence,
                  decision,
                  conditions,
                  until,
                  reason,
                })
              }
            >
              Record professional decision
            </Button>
            <ReviewHistory entries={a.history} />
            {a.privilege && (
              <Details
                rows={[
                  ["Recorded decision", a.privilege.decision],
                  ["Action scope", a.privilege.action],
                  ["Reviewer", a.privilege.reviewer],
                  ["Conditions", a.privilege.conditions || "None recorded"],
                  ["Validity", a.privilege.until],
                ]}
              />
            )}
          </>
        ) : (
          <p>
            No approved workforce appointment is ready for professional review.
          </p>
        )}
        <p className="field-hint">
          A job title, account role or appointment is not evidence of clinical
          competence. This prototype neither validates credentials nor creates a
          legal approval.
        </p>
        <Button onClick={() => go("WF05")}>
          Return to workforce appointments
        </Button>
      </section>
    </>
  );
}
export function StaffWorkspace({
  institution,
  person,
  appointment,
  onChoose,
  children,
}) {
  const service = institution.services.find(
    (s) => s.id === appointment?.serviceId,
  );
  if (!appointment)
    return (
      <>
        <PageTitle title="Workspace access" subtitle={member(person)} />
        <section className="access-state">
          <h2>No active workspace assignment</h2>
          <p>
            Draft, future, expired, ended and external-provider arrangements do
            not open a local professional workspace.
          </p>
        </section>
      </>
    );
  return (
    <>
      <PageTitle
        title={service.name}
        subtitle={`${member(person)} · ${appointment.function}`}
      />
      <Details
        rows={[
          ["Institution", institution.name],
          [
            "Accountable department",
            service.department || "Combined / directly managed service",
          ],
          [
            "Appointment validity",
            `${appointment.start} to ${appointment.end}`,
          ],
          ["Duty scope", appointment.scope],
          [
            "Professional decision",
            appointment.privilege
              ? `${appointment.privilege.decision} · ${appointment.privilege.action}`
              : "Separate professional review required",
          ],
        ]}
      />
      {children || (
        <section className="empty">
          <h2>No allocated duties in this staff-entry review</h2>
          <p>
            Workspace membership does not expose every patient in the
            department. Case, team and service relationships determine the work
            shown here.
          </p>
        </section>
      )}
      {activeAppointments(institution, person).length > 1 && (
        <Button onClick={onChoose}>Choose another assigned workspace</Button>
      )}
    </>
  );
}

function ReviewHistory({ entries }) {
  if (!entries.length) return null;
  return (
    <details className="review-history">
      <summary>View retained decision history ({entries.length})</summary>
      <ol>
        {entries.map((e, i) => (
          <li key={i}>
            <h3>{e.outcome || "Configuration version " + e.version}</h3>
            <Details
              rows={Object.entries({
                "Previous owner": e.configuration?.owner,
                "Previous delivery": e.configuration?.delivery,
                "Previous duty scope": e.scope,
                "Previous function": e.previousFunction,
                "Previous validity": e.previousValidity,
                "Change reason": e.reason,
                "Review reason": e.decisionReason,
                Reviewer: e.reviewer,
                "Action scope": e.action,
                Conditions: e.conditions,
                "Valid until": e.until,
              }).filter(([_, v]) => v)}
            />
          </li>
        ))}
      </ol>
    </details>
  );
}
