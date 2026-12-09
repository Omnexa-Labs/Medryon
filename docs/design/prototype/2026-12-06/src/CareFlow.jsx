import React, { useState } from "react";
import { Badge, Button, Details, Dialog, Field, PageTitle } from "./ui.jsx";
import { staff } from "./organization.mjs";
import {
  careAppointments,
  mayDocument,
  serviceName,
  visibleEpisodes,
} from "./care.mjs";

const person = (institution, id) => {
  const a = institution.assignments.find((a) => a.id === id);
  return (
    staff.find((p) => p.id === a?.staffId)?.name || "Awaiting accountable owner"
  );
};
const label = (institution, a) =>
  `${person(institution, a.id)} · ${a.function} · ${serviceName(institution, a.serviceId)}`;

export function CareArrivals({ care, institution, careChange, go }) {
  const [open, setOpen] = useState(false);
  const [identity, setIdentity] = useState("Reported");
  return (
    <>
      <PageTitle
        title="Patient arrival & intake"
        subtitle="Identity, urgency and receiving service stay explicit."
      >
        <Button variant="primary" onClick={() => setOpen(true)}>
          Register synthetic arrival
        </Button>
      </PageTitle>
      <p>
        Urgent care can begin with a temporary identity. Reconciliation remains
        visible until an authorised identity decision is recorded.
      </p>
      <div className="table-wrap">
        <table className="work-table">
          <thead>
            <tr>
              <th>Patient / episode</th>
              <th>Receiving service</th>
              <th>Identity</th>
              <th>Responsibility</th>
            </tr>
          </thead>
          <tbody>
            {care.episodes.map((e) => (
              <tr key={e.id}>
                <td>
                  <strong>{e.name}</strong>
                  <small>
                    {e.id} · {e.urgent ? "Urgent presentation" : e.kind}
                  </small>
                </td>
                <td>{serviceName(institution, e.serviceId)}</td>
                <td>
                  <Badge>{e.identity}</Badge>
                </td>
                <td>
                  {person(institution, e.owner)}
                  <small>{e.status}</small>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!care.episodes.length && (
          <p className="empty">
            No arrivals in this institution’s walkthrough.
          </p>
        )}
      </div>
      <Button onClick={() => go("WF07")}>Preview service coordination</Button>
      {open && (
        <Dialog
          title="Register synthetic arrival"
          onClose={() => setOpen(false)}
        >
          <form
            className="form-column"
            onSubmit={(event) => {
              event.preventDefault();
              const f = Object.fromEntries(new FormData(event.currentTarget));
              if (
                careChange({
                  ...f,
                  type: "ARRIVE",
                  actor: "access",
                  urgent: f.urgent === "on",
                })
              )
                setOpen(false);
            }}
          >
            <Field label="Display name">
              <input
                name="name"
                placeholder="Synthetic person or temporary label"
              />
            </Field>
            <Field label="Identity certainty">
              <select
                name="identity"
                value={identity}
                onChange={(e) => setIdentity(e.target.value)}
              >
                {["Reported", "Verified", "Temporary identity"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
            {identity === "Temporary identity" && (
              <Field label="Identity reconciliation note">
                <textarea
                  name="identityReason"
                  required
                  placeholder="What remains uncertain and who will reconcile it"
                />
              </Field>
            )}
            <label className="checkbox">
              <input type="checkbox" name="urgent" /> Urgent presentation —
              follow the local escalation pathway
            </label>
            <Field label="Episode purpose">
              <select name="kind">
                <option>Clinical care</option>
                <option>Diagnostic service</option>
              </select>
            </Field>
            <Field label="Receiving service">
              <select name="serviceId" required>
                <option value="">Choose a configured local service</option>
                {institution.services
                  .filter(
                    (s) => s.status === "Active" && s.delivery === "On site",
                  )
                  .map((s) => (
                    <option value={s.id} key={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Arrival purpose">
              <textarea
                name="reason"
                required
                placeholder="Minimum necessary intake information"
              />
            </Field>
            <Button variant="primary" type="submit">
              Record arrival
            </Button>
          </form>
        </Dialog>
      )}
    </>
  );
}

export function CareCoordination({
  care,
  institution,
  careChange,
  previewStaff,
}) {
  const [selected, setSelected] = useState(null);
  const [identity, setIdentity] = useState(null);
  const episode = care.episodes.find((e) => e.id === selected);
  return (
    <>
      <PageTitle
        title="Service coordination"
        subtitle="Allocate explicit patient duties to approved appointments."
      />
      {!care.episodes.length && (
        <p className="empty">
          Register an arrival before allocating care or service work.
        </p>
      )}
      {care.episodes.map((e) => (
        <section key={e.id}>
          <div className="page-title">
            <div>
              <h2>{e.name}</h2>
              <p>
                {e.id} · {serviceName(institution, e.serviceId)} · {e.kind}
              </p>
            </div>
            <Badge>{e.status}</Badge>
          </div>
          <Details
            rows={[
              ["Identity", e.identity],
              ["Accountable owner", person(institution, e.owner)],
              [
                "Contributing professionals",
                e.team.length
                  ? e.team
                      .map(
                        (t) =>
                          `${person(institution, t.assignmentId)} — ${t.scope}`,
                      )
                      .join("; ")
                  : "None allocated",
              ],
            ]}
          />
          <div className="inline-actions">
            <Button onClick={() => setSelected(e.id)}>Allocate duty</Button>
            {e.owner && (
              <Button
                onClick={() =>
                  previewStaff(
                    institution.assignments.find((a) => a.id === e.owner)
                      .staffId,
                  )
                }
              >
                Preview accountable professional
              </Button>
            )}
            {e.identity === "Temporary identity" && (
              <Button onClick={() => setIdentity(e.id)}>
                Review identity reconciliation
              </Button>
            )}
          </div>
        </section>
      ))}
      {episode && (
        <Dialog
          title={`Allocate duty · ${episode.id}`}
          onClose={() => setSelected(null)}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const f = Object.fromEntries(new FormData(event.currentTarget));
              if (
                careChange({
                  ...f,
                  type: "ALLOCATE",
                  actor: "coordinator",
                  episodeId: episode.id,
                })
              )
                setSelected(null);
            }}
          >
            <Field label="Responsibility">
              <select name="kind">
                {!episode.owner && <option>Accountable owner</option>}
                <option>Contributing professional</option>
              </select>
            </Field>
            <Field label="Approved appointment">
              <select name="assignmentId" required>
                <option value="">
                  Choose a professional in the receiving service
                </option>
                {careAppointments(institution)
                  .filter((a) => a.serviceId === episode.serviceId)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {label(institution, a)}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Duty scope">
              <textarea
                name="scope"
                required
                placeholder="Named responsibility and boundaries"
              />
            </Field>
            <p>
              Allocation establishes a patient relationship. Professional action
              privileges remain separate.
            </p>
            <Button variant="primary">Record allocation</Button>
          </form>
        </Dialog>
      )}
      {identity && (
        <Dialog
          title="Separate identity reviewer"
          onClose={() => setIdentity(null)}
        >
          <p>
            This records an identity decision without merging records or erasing
            the temporary identity history.
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const f = Object.fromEntries(new FormData(event.currentTarget));
              if (
                careChange({
                  ...f,
                  type: "IDENTIFY",
                  actor: "access",
                  episodeId: identity,
                })
              )
                setIdentity(null);
            }}
          >
            <Field label="Reconciled display name">
              <input name="name" required />
            </Field>
            <Field label="Verification evidence">
              <textarea name="reason" required />
            </Field>
            <Button variant="primary">Record identity verification</Button>
          </form>
        </Dialog>
      )}
    </>
  );
}

export function CareWorklist({
  care,
  institution,
  appointment,
  careChange,
  openEpisode,
}) {
  const episodes = visibleEpisodes(care, institution, appointment.id);
  const offers = care.episodes.flatMap((e) =>
    [
      ...e.transfers.map((o) => ({ ...o, kind: "Transfer" })),
      ...e.consultations.map((o) => ({ ...o, kind: "Consultation" })),
    ]
      .filter((o) => o.receiver === appointment.id && o.status === "Offered")
      .map((o) => ({ ...o, episode: e })),
  );
  return (
    <>
      <section>
        <h2>My allocated work</h2>
        {!episodes.length && (
          <p className="empty">
            No allocated patient or accepted service duties. Department
            membership alone does not expose other cases.
          </p>
        )}
        <div className="assigned-list">
          {episodes.map((e) => (
            <button key={e.id} onClick={() => openEpisode(e.id)}>
              <strong>
                {e.name} · {e.id}
              </strong>
              <span>
                {e.owner === appointment.id
                  ? "Accountable owner"
                  : e.team.some((t) => t.assignmentId === appointment.id)
                    ? "Contributing professional"
                    : "Accepted consultation"}{" "}
                · {e.identity}
              </span>
            </button>
          ))}
        </div>
      </section>
      {offers.length > 0 && (
        <section>
          <h2>Named offers awaiting your decision</h2>
          {offers.map((o) => (
            <OfferDecision
              key={o.id}
              offer={o}
              institution={institution}
              appointment={appointment}
              careChange={careChange}
            />
          ))}
        </section>
      )}
    </>
  );
}
function OfferDecision({ offer: o, institution, appointment, careChange }) {
  const [decision, setDecision] = useState("Accepted");
  const [reason, setReason] = useState("");
  return (
    <article className="care-offer">
      <h3>
        {o.kind} · {o.episode.name} · {o.episode.id}
      </h3>
      <p>
        {person(institution, o.sender)} →{" "}
        {serviceName(institution, o.targetService)}
      </p>
      <p>{o.scope}</p>
      <p>
        {o.kind === "Transfer"
          ? "The sender retains responsibility until you accept. Physical arrival is a separate fact."
          : "Accepting this consultation adds only the stated service duty; overall care stays with the sending owner."}
      </p>
      <Field label="Receiving decision">
        <select value={decision} onChange={(e) => setDecision(e.target.value)}>
          <option>Accepted</option>
          <option>Declined</option>
        </select>
      </Field>
      <Field label="Decision reason">
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <Button
        variant="primary"
        onClick={() =>
          careChange({
            type: "RESPOND",
            actor: "professional",
            assignmentId: appointment.id,
            episodeId: o.episode.id,
            offerId: o.id,
            decision,
            reason,
          })
        }
      >
        Record receiving decision
      </Button>
    </article>
  );
}

export function CareEpisode({
  care,
  episodeId,
  institution,
  appointment,
  careChange,
  go,
}) {
  const [offer, setOffer] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const episode = visibleEpisodes(care, institution, appointment.id).find(
    (e) => e.id === episodeId,
  );
  if (!episode)
    return (
      <>
        <PageTitle title="Outside this care relationship" />
        <p>This appointment has no current duty for the selected episode.</p>
        <Button onClick={() => go("WF08")}>Return to assigned work</Button>
      </>
    );
  const canWrite = mayDocument(institution, appointment.id);
  const consultationOnly =
    episode.owner !== appointment.id &&
    !episode.team.some((t) => t.assignmentId === appointment.id);
  const ownConsultations = episode.consultations.filter(
    (c) => c.receiver === appointment.id && c.status === "Accepted",
  );
  const draft = care.drafts?.[`${episode.id}:${appointment.id}`]?.content || "";
  const act = (values) =>
    careChange({
      actor: "professional",
      assignmentId: appointment.id,
      episodeId: episode.id,
      ...values,
    });
  return (
    <>
      <div className="care-patient-context">
        <strong>
          {episode.name} · {episode.id}
        </strong>
        <span>
          {episode.identity} ·{" "}
          {episode.urgent ? "Urgent presentation" : episode.kind}
        </span>
        <span>Allergies: not recorded — review required</span>
      </div>
      <PageTitle
        title="Patient care & responsibilities"
        subtitle={serviceName(institution, episode.serviceId)}
      >
        <Button onClick={() => go("WF08")}>My allocated work</Button>
      </PageTitle>
      <div className="two-column">
        <section>
          <h2>Current work</h2>
          <Details
            rows={[
              [
                consultationOnly
                  ? "Accepted consultation scope"
                  : "Arrival purpose",
                consultationOnly
                  ? ownConsultations.map((c) => c.scope).join("; ")
                  : episode.reason,
              ],
              ["Accountable owner", person(institution, episode.owner)],
              [
                "Your relationship",
                episode.owner === appointment.id
                  ? "Accountable care owner"
                  : "Scoped contribution / accepted consultation",
              ],
            ]}
          />
          <h2>Assessment & documentation</h2>
          {!canWrite && (
            <p className="warning">
              A patient relationship permits this view. Writing requires a
              separate professional decision for “Care documentation”.
            </p>
          )}
          <Field label="Unsigned assessment draft">
            <textarea
              rows={5}
              disabled={!canWrite}
              value={draft}
              onChange={(e) => act({ type: "DRAFT", content: e.target.value })}
            />
          </Field>
          <p className="field-hint">
            Draft stays with this institution, episode and original author when
            you leave.
          </p>
          <Button
            disabled={!canWrite || !draft.trim()}
            onClick={() => act({ type: "ASSESS", content: draft })}
          >
            Save unsigned assessment
          </Button>
          {episode.notes
            .filter((n) => !consultationOnly || n.author === appointment.id)
            .map((n) => (
              <article className="care-offer" key={n.sequence}>
                <strong>
                  {person(institution, n.author)} · Version {n.sequence}
                </strong>
                <p>{n.content}</p>
                <Badge>{n.status}</Badge>
                {n.status === "Unsigned" &&
                  ((n.author === appointment.id &&
                    appointment.function !== "Supervised contribution") ||
                    institution.assignments.find((a) => a.id === n.author)
                      ?.supervisor === appointment.id) && (
                    <Button
                      disabled={!canWrite}
                      onClick={() => setConfirm(n.sequence)}
                    >
                      Review simulated confirmation
                    </Button>
                  )}
              </article>
            ))}
        </section>
        <aside className="detail-rail">
          <h2>Care team</h2>
          <p>{person(institution, episode.owner)} · Accountable owner</p>
          {episode.team.map((t) => (
            <p key={t.assignmentId}>
              {person(institution, t.assignmentId)} · {t.scope}
            </p>
          ))}
          {episode.owner === appointment.id && (
            <Button variant="primary" onClick={() => setOffer(true)}>
              Request consultation or handover
            </Button>
          )}
          {[
            ...episode.transfers.map((x) => ({ ...x, kind: "Transfer" })),
            ...episode.consultations.map((x) => ({
              ...x,
              kind: "Consultation",
            })),
          ]
            .filter((o) => !consultationOnly || o.receiver === appointment.id)
            .map((o) => (
              <article className="care-offer" key={o.id}>
                <strong>
                  {o.kind} · {person(institution, o.receiver)}
                </strong>
                <p>{o.scope}</p>
                <Badge>{o.status}</Badge>
                {o.reason && <p>{o.reason}</p>}
              </article>
            ))}
        </aside>
      </div>
      {!consultationOnly && (
        <details className="review-history">
          <summary>Episode history ({episode.history.length})</summary>
          <ol>
            {episode.history.map((e) => (
              <li key={e.sequence}>
                {e.type} ·{" "}
                {person(institution, e.actor) === "Awaiting accountable owner"
                  ? e.actor
                  : person(institution, e.actor)}{" "}
                · {e.reason}
              </li>
            ))}
          </ol>
        </details>
      )}
      {offer && (
        <Dialog
          title="Consultation or responsibility transfer"
          onClose={() => setOffer(false)}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const f = Object.fromEntries(new FormData(event.currentTarget));
              if (act({ ...f, type: "OFFER" })) setOffer(false);
            }}
          >
            <Field label="Request type">
              <select name="kind">
                <option>Consultation</option>
                <option>Transfer</option>
              </select>
            </Field>
            <Field label="Named receiving appointment">
              <select name="receiverId" required>
                <option value="">
                  Choose a configured receiving appointment
                </option>
                {careAppointments(institution)
                  .filter((a) => a.id !== appointment.id)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {label(institution, a)}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Scope and pending responsibilities">
              <textarea name="scope" required />
            </Field>
            <p>
              Consultation adds a scoped duty. Transfer changes the accountable
              owner only after acceptance. External provider arrangements do not
              grant local workspaces.
            </p>
            <Button variant="primary">Send named offer</Button>
          </form>
        </Dialog>
      )}
      {confirm && (
        <Dialog
          title="Review synthetic documentation"
          onClose={() => setConfirm(null)}
        >
          <p>{episode.notes.find((n) => n.sequence === confirm)?.content}</p>
          <p>
            This records a design-review confirmation only. It does not create a
            legal signature.
          </p>
          <Button
            variant="primary"
            onClick={() => {
              if (
                act({
                  type:
                    episode.notes.find((n) => n.sequence === confirm)
                      ?.author === appointment.id
                      ? "CONFIRM"
                      : "SUPERVISE",
                  noteSequence: confirm,
                  confirmed: true,
                })
              )
                setConfirm(null);
            }}
          >
            Confirm this version in the prototype
          </Button>
        </Dialog>
      )}
    </>
  );
}
