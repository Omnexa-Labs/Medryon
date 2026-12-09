import React, { useState } from "react";
import {
  Badge,
  Button,
  Details,
  Dialog,
  Field,
  PageTitle,
  Search,
} from "./ui.jsx";
import { staff } from "./organization.mjs";
import { appointment, visibleEpisodes, serviceName } from "./care.mjs";
import {
  workflows,
  eligibleFor,
  hospitalVisible,
  itemOwner,
} from "./hospital.mjs";
export const workViews = new Set([
  "WF10",
  "WF11",
  "WF12",
  "WF13",
  "WF14",
  "WF15",
  "WF16",
  "WF17",
  "WF18",
  "WF19",
  "WF20",
  "WF21",
  "WF23",
  "WF24",
  "WF25",
  "WF26",
  "WF27",
  "WF28",
  "WF29",
  "WF30",
  "WF31",
  "WF32",
  "WF33",
  "WF34",
  "WF35",
  "WF36",
  "WF38",
  "WF43",
  "CF03",
  "CF04",
  "CF05",
]);
export const workName = (inst, id) => {
  const a = inst.assignments.find((x) => x.id === id);
  return (
    staff.find((p) => p.id === a?.staffId)?.name || "Unavailable appointment"
  );
};
const appointmentLabel = (inst, a) =>
  `${workName(inst, a.id)} · ${a.function} · ${serviceName(inst, a.serviceId)}`;
const viewFunctions = {
  WF10: ["Clinical practice"],
  WF11: ["Clinical practice"],
  WF12: ["Clinical practice"],
  WF13: ["Medicines review"],
  WF14: ["Nursing care"],
  WF15: ["Analytical work"],
  WF16: ["Analytical work"],
  WF17: ["Diagnostic reporting"],
  WF18: ["Analytical work", "Diagnostic reporting"],
  WF19: ["Clinical practice", "Procedural care"],
  WF20: ["Resource coordination", "Procedural care", "Nursing care"],
  WF21: ["Resource coordination", "Nursing care", "Clinical practice"],
  WF23: ["Allied professional care", "Clinical practice"],
  WF24: ["Resource coordination"],
  WF25: ["Financial operations", "Governance review"],
  WF26: ["Governance review"],
  WF27: ["Technical operations"],
  WF28: ["Scientific work"],
  WF29: ["Scientific work"],
  WF30: ["Scientific work"],
  WF31: ["Scientific work"],
  WF32: ["Scientific review"],
  WF33: ["Scientific review", "Scientific work"],
  WF34: ["Supervised contribution", "Clinical practice"],
  WF36: ["Analytical work", "Diagnostic reporting", "Allied professional care"],
  WF38: ["Clinical practice"],
  WF43: ["Clinical practice", "Nursing care"],
  CF03: ["Analytical work"],
  CF04: ["Clinical practice", "Procedural care"],
  CF05: ["Clinical practice"],
};
export function workActors(inst, viewId) {
  return inst.assignments.filter(
    (a) =>
      appointment(inst, a.id) &&
      (!viewFunctions[viewId] || viewFunctions[viewId].includes(a.function)),
  );
}
export function reviewWorkActor(inst, viewId, chosen) {
  const actors = workActors(inst, viewId);
  return (
    actors.find((a) => a.id === chosen) ||
    actors.find((a) => a.staffId.startsWith("demo-")) ||
    actors[0]
  );
}
export function HospitalWork({
  s,
  institution,
  care,
  hospital,
  hospitalChange,
  appointment: fixedAppointment,
  episodeId,
  prepareDemo,
  previewStaff,
  go,
  previewAppointmentId,
  onPreviewAppointmentChange,
}) {
  const [selected, setSelected] = useState(null),
    [create, setCreate] = useState(false),
    [query, setQuery] = useState("");
  const actors = workActors(institution, s.id);
  const actor =
    fixedAppointment ||
    reviewWorkActor(institution, s.id, previewAppointmentId);
  const ids = Object.entries(workflows)
    .filter(
      ([, d]) =>
        (!fixedAppointment ||
          Object.values(d.roles).includes(fixedAppointment.function)) &&
        (episodeId ||
          ["WF11", "WF35", "WF38"].includes(s.id) ||
          d.views.includes(s.id)),
    )
    .map(([k]) => k);
  const visible = actor
    ? hospitalVisible(hospital, institution, actor.id).filter(
        (w) =>
          ids.includes(w.kind) && (!episodeId || w.episodeId === episodeId),
      )
    : [];
  const rows = visible.filter((w) =>
    `${w.id} ${w.title} ${w.patient?.name || ""} ${w.status}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const item = visible.find((w) => w.id === selected);
  const creatable = ids.filter((k) =>
    eligibleFor(institution, k, workflows[k].create).some(
      (a) => a.id === actor?.id,
    ),
  );
  return (
    <section className="hospital-work">
      <PageTitle
        level={fixedAppointment && (episodeId || s.id === "WF35") ? 2 : 1}
        title={episodeId ? "Requests & continuing work" : s.title}
        subtitle="Connected synthetic workflow · Decisions and original evidence remain linked."
      >
        {creatable.length > 0 && (
          <Button variant="primary" onClick={() => setCreate(true)}>
            Create work item
          </Button>
        )}
      </PageTitle>
      {!fixedAppointment && (
        <div className="review-actor">
          <strong>Separate appointment preview</strong>
          <p>
            This is a reviewer control. A practitioner cannot change department
            or acquire these permissions.
          </p>
          <Field label="Preview approved working appointment">
            <select
              value={actor?.id || ""}
              onChange={(e) => {
                onPreviewAppointmentChange(e.target.value);
                setSelected(null);
              }}
            >
              <option value="" disabled>
                Select an approved appointment
              </option>
              {actors.map((a) => (
                <option value={a.id} key={a.id}>
                  {appointmentLabel(institution, a)}
                </option>
              ))}
            </select>
          </Field>
          {actor && (
            <Button variant="text" onClick={() => previewStaff(actor.staffId)}>
              Open this person’s assigned workspace
            </Button>
          )}
        </div>
      )}
      {!institution.walkthroughPrepared && (
        <div className="workflow-empty">
          <h2>Prepare a connected walkthrough</h2>
          <p>
            Add clearly labelled synthetic appointments, separate professional
            approvals and one allocated patient. Existing institution work stays
            intact.
          </p>
          <Button onClick={prepareDemo}>
            Prepare whole-hospital walkthrough
          </Button>
        </div>
      )}
      <Search
        value={query}
        onChange={setQuery}
        placeholder="Find work, patient or status"
      />
      <div className="table-wrap">
        <table className="workflow-table">
          <thead>
            <tr>
              <th>Work & original context</th>
              <th>Progress</th>
              <th>Next responsible owner</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.id}>
                <td>
                  <strong>{w.title}</strong>
                  <small>
                    {w.id} · {workflows[w.kind].name}
                  </small>
                  <small>
                    {w.episodeId
                      ? `${w.patient.name} · ${w.episodeId}`
                      : "Institution work · no clinical chart"}
                  </small>
                </td>
                <td>
                  <Badge>{w.uncertain ? "Outcome uncertain" : w.status}</Badge>
                  {w.closure && <p>Closed with an alternative: {w.closure}</p>}
                  <small>
                    {w.position} / {workflows[w.kind].steps.length} steps
                  </small>
                </td>
                <td>
                  {workName(institution, itemOwner(w))}
                  <small>
                    {w.returned
                      ? "Revision required from original sender"
                      : workflows[w.kind].steps[w.position]?.action ||
                        "Completion retained"}
                  </small>
                </td>
                <td>
                  <Button onClick={() => setSelected(w.id)}>Open {w.id}</Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && (
        <p className="empty">
          No matching work allocated to this appointment. Requesting care,
          service fulfilment and review are separate duties.
        </p>
      )}
      {!fixedAppointment && (
        <div className="workflow-catalogue">
          {ids.map((k) => (
            <article key={k}>
              <h3>{workflows[k].name}</h3>
              <p>{workflows[k].steps.map((x) => x.status).join(" → ")}</p>
              <small>{Object.values(workflows[k].roles).join(" · ")}</small>
            </article>
          ))}
        </div>
      )}
      {create && actor && (
        <CreateWork
          kinds={creatable}
          actor={actor}
          care={care}
          institution={institution}
          episodeId={episodeId}
          close={() => setCreate(false)}
          submit={(e) => {
            if (hospitalChange(e)) {
              setCreate(false);
              return true;
            }
            return false;
          }}
        />
      )}
      {item && actor && (
        <WorkDetail
          key={`${item.id}-${actor.id}`}
          item={item}
          actor={actor}
          institution={institution}
          change={hospitalChange}
          draft={hospital.drafts?.[`${item.id}:${actor.id}`] || ""}
          close={() => setSelected(null)}
          go={go}
        />
      )}
    </section>
  );
}
function CreateWork({
  kinds,
  actor,
  care,
  institution,
  episodeId,
  close,
  submit,
}) {
  const [kind, setKind] = useState(kinds[0]),
    [values, setValues] = useState({});
  const d = workflows[kind];
  const episodes = visibleEpisodes(care, institution, actor.id).filter(
    (e) => d.create !== "care" || e.owner === actor.id,
  );
  return (
    <Dialog title="Create scoped work" onClose={close} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.currentTarget));
          const owners = Object.fromEntries(
            Object.keys(d.roles).map((r) => [
              r,
              r === d.create ? actor.id : f[`owner-${r}`],
            ]),
          );
          submit({
            type: "CREATE",
            kind,
            assignmentId: actor.id,
            title: f.title,
            purpose: f.purpose,
            episodeId: f.episodeId,
            serviceId: f.serviceId,
            owners,
          });
        }}
      >
        <Field label="Workflow">
          <select
            name="kind"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {workflows[k].name}
              </option>
            ))}
          </select>
        </Field>
        {d.patient && (
          <Field label="Allocated patient episode">
            <select
              name="episodeId"
              required
              defaultValue={episodeId || episodes[0]?.id || ""}
            >
              <option value="" disabled>
                Choose allocated episode
              </option>
              {episodes.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} · {e.id} · {e.identity}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Work title">
          <input
            name="title"
            required
            placeholder={`Synthetic ${d.name.toLowerCase()}`}
            value={values.title || ""}
            onChange={(e) => setValues({ ...values, title: e.target.value })}
          />
        </Field>
        <Field label="Purpose and permitted scope">
          <textarea
            name="purpose"
            required
            rows={3}
            placeholder="Minimum relevant context, intended outcome and boundaries"
            value={values.purpose || ""}
            onChange={(e) => setValues({ ...values, purpose: e.target.value })}
          />
        </Field>
        {d.external && (
          <Field label="Agreed receiving service">
            <select name="serviceId" required>
              <option value="">
                Choose configured external or network service
              </option>
              {institution.services
                .filter(
                  (s) =>
                    s.status === "Active" &&
                    s.delivery !== "On site" &&
                    s.delivery !== "Not offered",
                )
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.provider}
                  </option>
                ))}
            </select>
          </Field>
        )}
        <h3>Named responsibilities</h3>
        <p>
          These appointments have separate synthetic workflow approvals.
          Accepting service work does not transfer overall care.
        </p>
        {Object.entries(d.roles).map(([r, fn]) =>
          r === d.create ? (
            <p key={r}>
              <strong>{fn}</strong> · {workName(institution, actor.id)}
            </p>
          ) : (
            <Field key={`${kind}-${r}`} label={`${fn} appointment`}>
              <select
                name={`owner-${r}`}
                required
                defaultValue={
                  eligibleFor(institution, kind, r).find(
                    (a) =>
                      a.staffId.startsWith("demo-") &&
                      (r !== "reviewer" || a.id !== actor.id),
                  )?.id || ""
                }
              >
                <option value="">Choose approved recipient</option>
                {eligibleFor(institution, kind, r)
                  .filter((a) => r !== "reviewer" || a.id !== actor.id)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {appointmentLabel(institution, a)}
                    </option>
                  ))}
              </select>
            </Field>
          ),
        )}
        <Button variant="primary">Save scoped draft</Button>
      </form>
    </Dialog>
  );
}
function WorkDetail({
  item: w,
  actor,
  institution,
  change,
  draft: evidence,
  close,
  go,
}) {
  const [confirmed, setConfirmed] = useState(false);
  const setEvidence = (evidence) =>
    change({ type: "DRAFT", itemId: w.id, assignmentId: actor.id, evidence });
  const d = workflows[w.kind],
    stage = w.status === "Resolved" ? null : d.steps[w.position],
    canAct = itemOwner(w) === actor.id;
  const act = (type) => {
    if (
      change({
        type,
        itemId: w.id,
        assignmentId: actor.id,
        evidence,
        confirmed,
      })
    ) {
      setConfirmed(false);
    }
  };
  return (
    <Dialog
      title={`${w.id} · ${w.title}`}
      onClose={close}
      wide
      context={
        w.patient && (
          <>
            <strong>
              {w.patient.name} · {w.episodeId}
            </strong>
            <span>{w.patient.identity} · Synthetic data</span>
          </>
        )
      }
    >
      <Badge>{w.uncertain ? "Outcome uncertain" : w.status}</Badge>
      <p className="workflow-purpose">{w.purpose}</p>
      <Details
        rows={[
          ["Requesting owner", workName(institution, w.requester || w.sender)],
          ["Current step owner", workName(institution, itemOwner(w))],
          [
            "Care responsibility",
            w.episodeId
              ? "Retained by the episode owner; a service request does not transfer it"
              : "No patient-care authority",
          ],
          ...(w.serviceId
            ? [["Receiving arrangement", serviceName(institution, w.serviceId)]]
            : []),
        ]}
      />
      <ol className="workflow-steps">
        {d.steps.map((x, i) => (
          <li
            key={x.action}
            className={
              i < w.position ? "complete" : i === w.position ? "current" : ""
            }
          >
            <span>{i + 1}</span>
            <div>
              <strong>{x.action}</strong>
              <small>{workName(institution, w.owners[x.role])}</small>
            </div>
            {i < w.position && <Badge>Recorded</Badge>}
          </li>
        ))}
      </ol>
      {w.status === "Declined" && (
        <section className="workflow-decision">
          <h3>Sending owner follow-up</h3>
          <p>
            Record the alternative and continuing responsibilities before
            closing this refused request.
          </p>
          <Field label="Decision evidence">
            <textarea
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
            />
          </Field>
          <Button
            variant="primary"
            disabled={actor.id !== w.sender || !evidence.trim()}
            onClick={() => act("RESOLVE_DECLINE")}
          >
            Record alternative and close request
          </Button>
        </section>
      )}
      {stage && w.status !== "Declined" && (
        <section className="workflow-decision">
          <h3>
            {w.returned
              ? "Revision required"
              : w.uncertain
                ? "Reconcile original operation"
                : stage.action}
          </h3>
          <p>
            {w.returned
              ? "The sender must address the recorded reason before work resumes."
              : stage.evidence}
          </p>
          <Field label="Decision evidence">
            <textarea
              rows={4}
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
              placeholder="Synthetic references and actual walkthrough outcome"
            />
          </Field>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            I reviewed the original context, evidence and this version. This is
            a simulated decision.
          </label>
          <div className="inline-actions">
            {w.returned ? (
              <Button
                variant="primary"
                disabled={actor.id !== w.sender || !evidence.trim()}
                onClick={() => act("REVISE")}
              >
                Resubmit revised work
              </Button>
            ) : w.uncertain ? (
              <Button
                variant="primary"
                disabled={!canAct || !evidence.trim()}
                onClick={() => act("RECONCILE")}
              >
                Record reconciled outcome
              </Button>
            ) : (
              <>
                <Button
                  variant="primary"
                  disabled={!canAct || !confirmed || !evidence.trim()}
                  onClick={() => act("ADVANCE")}
                >
                  {stage.action}
                </Button>
                {w.position > 0 && actor.id !== w.sender && (
                  <>
                    <Button
                      disabled={!canAct || !evidence.trim()}
                      onClick={() => act("RETURN")}
                    >
                      Return with reason
                    </Button>
                    <Button
                      disabled={!canAct || !evidence.trim()}
                      onClick={() => act("DECLINE")}
                    >
                      Decline with reason
                    </Button>
                  </>
                )}
                <Button
                  disabled={!canAct || !evidence.trim()}
                  onClick={() => act("UNCERTAIN")}
                >
                  Record uncertain outcome
                </Button>
              </>
            )}
          </div>
          {!canAct && !w.returned && (
            <p className="field-hint">
              The next step belongs to {workName(institution, itemOwner(w))}.
              Use Journey guide to preview that separate appointment.
            </p>
          )}
        </section>
      )}
      {["laboratory", "imaging"].includes(w.kind) &&
        ["Released", "Reviewed", "Resolved"].includes(w.status) &&
        w.owners.performer === actor.id && (
          <section>
            <h3>Correct a released report</h3>
            {!stage && (
              <Field label="Decision evidence">
                <textarea
                  value={evidence}
                  onChange={(e) => setEvidence(e.target.value)}
                />
              </Field>
            )}
            <p>
              A correction keeps the original and reopens the care owner’s
              review.
            </p>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              I reviewed this corrected synthetic version.
            </label>
            <Button
              disabled={!evidence.trim() || !confirmed}
              onClick={() => act("AMEND")}
            >
              Record report correction
            </Button>
          </section>
        )}
      <details open={w.versions.length > 0}>
        <summary>Evidence versions ({w.versions.length})</summary>
        {w.versions.map((v) => (
          <article className="care-offer" key={v.number}>
            <strong>
              Version {v.number} · {v.action}
            </strong>
            <small>{workName(institution, v.author)}</small>
            <p>{v.evidence}</p>
          </article>
        ))}
      </details>
      <details className="review-history">
        <summary>Decision history ({w.history.length})</summary>
        <ol>
          {w.history.map((h) => (
            <li key={h.sequence}>
              <strong>
                {h.type} · {workName(institution, h.actor)}
              </strong>
              <p>{h.evidence}</p>
              <small>Operation {h.operationId}</small>
            </li>
          ))}
        </ol>
      </details>
      <p className="field-hint">
        Local prototype state only. No legal signature, clinical order,
        financial transaction, external delivery or scientific computation is
        performed.
      </p>
    </Dialog>
  );
}
