import React, { useState } from "react";
import {
  Button,
  Badge,
  Icon,
  Search,
  Field,
  Details,
  PageTitle,
  Tabs,
} from "./ui.jsx";
const work = [
  [
    "Patient A",
    "SYN-001",
    "Assessment",
    "Assigned care team",
    "Assessment due",
    "Open case",
    "WF09",
  ],
  [
    "Patient B",
    "SYN-002",
    "Consultation",
    "Consulting clinician",
    "Accepted",
    "Review",
    "WF09",
  ],
  [
    "Patient C",
    "SYN-003",
    "Laboratory result",
    "Named review recipient",
    "Review required",
    "Review result",
    "WF11",
  ],
  [
    "Patient D",
    "SYN-004",
    "Follow-up",
    "Assigned care team",
    "In progress",
    "Open case",
    "WF09",
  ],
];
export function Worklist({ go, setPatient, state, compact = false }) {
  const [filter, setFilter] = useState("All work");
  const [query, setQuery] = useState("");
  const rows = work.filter(
    (r, i) =>
      (filter === "All work" ||
        (filter === "Needs attention" ? i % 2 === 0 : i % 2 === 1)) &&
      r.join(" ").toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <>
      <PageTitle
        title={compact ? "Compact practice work" : "My clinical work"}
        subtitle="Sunday, 6 December · Your assigned care responsibilities"
      >
        <Button onClick={() => go("WF22")}>Review handover</Button>
      </PageTitle>
      <div className="list-tools">
        <div className="segments" aria-label="Work filters">
          {[
            ["All work", 4],
            ["Needs attention", 2],
            ["In progress", 2],
          ].map(([x, n]) => (
            <button
              key={x}
              aria-pressed={filter === x}
              className={filter === x ? "active" : ""}
              onClick={() => setFilter(x)}
            >
              {x}
              <span>{n}</span>
            </button>
          ))}
        </div>
        <Search value={query} onChange={setQuery} />
      </div>
      <div className="table-wrap">
        <table className="work-table">
          <thead>
            <tr>
              {["Patient / work", "Responsibility", "Status", "Action"].map(
                (x) => (
                  <th key={x}>{x}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r[1]}>
                <td>
                  <strong>{r[0]}</strong>
                  <small>
                    {r[1]} · {r[2]}
                  </small>
                </td>
                <td>{r[3]}</td>
                <td>
                  <Badge>{r[4]}</Badge>
                </td>
                <td>
                  <Button
                    variant={i === 0 || r[1] === "SYN-004" ? "primary" : ""}
                    onClick={() => {
                      setPatient(r[1]);
                      go(r[6]);
                    }}
                  >
                    {r[5]}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <p className="empty">
            No work matches your search. Try another patient or task.
          </p>
        )}
      </div>
      <section className="continuity">
        <h2>Continuity of care</h2>
        <div className="continuity-rows">
          <button onClick={() => go("WF22")}>
            <strong>Pending handover</strong>
            <span>
              {state.handover.status === "Accepted"
                ? "Responsibility accepted by receiving team"
                : "1 responsibility awaiting acceptance"}
            </span>
            <Icon />
          </button>
          <button onClick={() => go("WF35")}>
            <strong>Unresolved delivery</strong>
            <span>1 request needs reconciliation</span>
            <Icon />
          </button>
        </div>
      </section>
    </>
  );
}
export function PatientBanner({ patient = "SYN-001", specimen = false }) {
  return (
    <div className="patient-banner">
      <div>
        <strong>
          {specimen
            ? "Specimen A"
            : `Patient ${String.fromCharCode(64 + Number(patient.slice(-1)))}`}
        </strong>
        <span>
          {specimen
            ? `SYN-L${patient.slice(-3)} · Request REQ-${patient}`
            : `${patient} · Episode EP-${patient.slice(-3)}`}
        </span>
      </div>
      <span>
        {specimen
          ? `Original patient: ${patient} · Acceptance check required`
          : "Allergies: not recorded — review required"}
      </span>
    </div>
  );
}
export function CaseView({ state, go, note, setNote, save, dirty }) {
  const [tab, setTab] = useState("Overview");
  return (
    <>
      <PageTitle
        title="Patient care"
        subtitle={`Assigned care team · ${state.signed ? "Simulated sign-off recorded" : "Unsigned documentation"}`}
      />
      <Tabs
        items={["Overview", "Assessment", "Requests", "Evidence", "History"]}
        selected={tab}
        onSelect={setTab}
      />
      {["Overview", "Assessment"].includes(tab) && (
        <section>
          <h2>Current assessment</h2>
          <Field label="Clinical notes">
            <textarea
              rows={5}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
          <p className="field-hint">
            {dirty
              ? "Unsaved changes"
              : "Unsigned draft · Original patient and author retained"}
          </p>
        </section>
      )}
      {tab === "Overview" && (
        <>
          <section>
            <h2>Responsibilities</h2>
            <Details
              rows={[
                ["Care team", state.handover.owner],
                [
                  "Outstanding work",
                  `Laboratory request · ${state.request.status}`,
                ],
              ]}
            />
          </section>
          <section>
            <h2>Evidence</h2>
            <Details
              rows={[
                ["Source", "Original clinical episode"],
                [
                  "Last reviewed",
                  state.request.status === "Reviewed"
                    ? "Clinical review recorded"
                    : "Not yet recorded",
                ],
              ]}
            />
          </section>
        </>
      )}
      {tab === "Requests" && (
        <section>
          <h2>Requested services</h2>
          <Details
            rows={[
              [state.request.service, state.request.status],
              ["Care responsibility", state.handover.owner],
            ]}
          />
          <Button onClick={() => go("WF10")}>Open service request</Button>
        </section>
      )}
      {tab === "Evidence" && (
        <section>
          <h2>Clinical evidence</h2>
          <p>No measurements are assumed normal or filled automatically.</p>
          <Button onClick={() => go("WF11")}>Open result review</Button>
        </section>
      )}
      {tab === "History" && (
        <section>
          <h2>Prototype activity</h2>
          <EventHistory state={state} />
        </section>
      )}
      <div className="action-bar">
        <span className="action-note">
          {dirty ? "Unsaved changes" : "Draft retained under original patient"}
        </span>
        <Button onClick={() => go("WF10")}>Request service</Button>
        <Button variant="primary" onClick={save}>
          Save unsigned draft
        </Button>
      </div>
    </>
  );
}
export function RequestView({ s, state, send, go }) {
  const [question, setQuestion] = useState(state.request.question);
  const [service, setService] = useState(state.request.service);
  const submitted = state.request.status !== "Draft";
  return (
    <>
      <PageTitle
        title={
          s.id === "CF05"
            ? "Network / external service request"
            : "Service request"
        }
        subtitle="Request the service without transferring overall patient care."
      />
      <div className="two-column">
        <section>
          <Field label="Requested service">
            <select
              value={service}
              onChange={(e) => setService(e.target.value)}
              disabled={submitted}
            >
              <option>Laboratory services</option>
              <option>Imaging services</option>
              <option>Rehabilitation</option>
              <option>Network diagnostic partner</option>
            </select>
          </Field>
          <Field label="Service question">
            <textarea
              rows={5}
              value={question}
              disabled={submitted}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Enter the question for the receiving service"
            />
          </Field>
          <Field label="Urgency">
            <select disabled={submitted}>
              <option>Routine · configured local pathway</option>
              <option>Urgent · follow approved escalation</option>
            </select>
          </Field>
          <Field label="Relevant context">
            <textarea
              rows={3}
              placeholder="Minimum necessary evidence and dependencies"
              disabled={submitted}
            />
          </Field>
          <div className="inline-actions">
            <Button
              variant="primary"
              disabled={submitted}
              onClick={() =>
                send({ type: "REQUEST", actor: "clinical", question, service })
              }
            >
              Submit service request
            </Button>
            {submitted && (
              <Button onClick={() => go("WF36")}>
                Preview receiving service
              </Button>
            )}
          </div>
        </section>
        <aside className="detail-rail">
          <h2>Request summary</h2>
          <Badge>{state.request.status}</Badge>
          <Details
            rows={[
              ["Reference", state.request.id],
              ["Accountable sender", "General Medicine"],
              ["Care responsibility", state.handover.owner],
              [
                "Receiving service",
                state.request.serviceOwner || "Awaiting acceptance",
              ],
            ]}
          />
        </aside>
      </div>
    </>
  );
}
export function ServiceDecision({ state, send, go }) {
  return (
    <>
      <PageTitle
        title="Receiving service response"
        subtitle="Review the original request before accepting the service duty."
      />
      <div className="two-column">
        <section>
          <Details
            rows={[
              ["Original request", state.request.id],
              [
                "Question",
                state.request.question ||
                  "No submitted request in this walkthrough",
              ],
              ["Requested service", state.request.service],
              ["Sender", "General Medicine"],
              ["Current state", state.request.status],
            ]}
          />
          <Field label="Receiving professional note">
            <textarea
              rows={4}
              placeholder="Suitability, capacity and any conditions"
            />
          </Field>
          <Button
            variant="primary"
            disabled={state.request.status !== "Awaiting response"}
            onClick={() =>
              send({ type: "ACCEPT_SERVICE", actor: "laboratory" })
            }
          >
            Accept service scope
          </Button>
          {state.request.status === "Accepted" && (
            <Button onClick={() => go("WF16")}>Open analytical work</Button>
          )}
        </section>
        <aside className="detail-rail">
          <h2>Responsibility</h2>
          <Details
            rows={[
              ["Overall care owner", state.handover.owner],
              ["Service owner", state.request.serviceOwner || "Not accepted"],
              ["Declined or uncertain work", "Returns to named sending owner"],
            ]}
          />
        </aside>
      </div>
    </>
  );
}
export function Handover({ receiving, state, send, go, patient }) {
  return (
    <>
      <PageTitle
        title={
          receiving ? "Receiving handover review" : "Responsibility & handover"
        }
        subtitle="A named receiving team must accept the stated duties."
      />
      <div className="two-column">
        <section>
          <Details
            rows={[
              ["Original case", `Synthetic patient · ${patient}`],
              ["Current accountable team", state.handover.owner],
              [
                "Offered responsibility",
                "Continuing care and outstanding result review",
              ],
              [
                "Outstanding work",
                `${state.request.service} · ${state.request.status}`,
              ],
              ["Handover state", state.handover.status],
            ]}
          />
          <Field
            label={receiving ? "Receiving decision note" : "Handover summary"}
          >
            <textarea
              rows={5}
              placeholder="Define the scope, outstanding duties and escalation arrangements"
            />
          </Field>
          <Button
            variant="primary"
            disabled={
              receiving
                ? state.handover.status !== "Awaiting acceptance"
                : state.handover.status !== "Not offered"
            }
            onClick={() =>
              send({
                type: receiving ? "ACCEPT_HANDOVER" : "OFFER",
                actor: receiving ? "receiving" : "clinical",
              })
            }
          >
            {receiving
              ? "Accept stated responsibility"
              : "Offer responsibility to receiving team"}
          </Button>
          {!receiving && state.handover.status === "Awaiting acceptance" && (
            <Button onClick={() => go("WF37")}>Preview named receiver</Button>
          )}
        </section>
        <aside className="detail-rail">
          <h2>Continuity</h2>
          <Badge>{state.handover.status}</Badge>
          <p>
            Sending responsibility stays in place until the named receiver
            accepts. Physical arrival is recorded separately.
          </p>
        </aside>
      </div>
    </>
  );
}
export function Signoff({ state, send, patient }) {
  const [confirmed, setConfirmed] = useState(false);
  return (
    <>
      <PageTitle
        title="Review before clinical sign-off"
        subtitle="Original patient · Current record version"
      />
      <section className="reading-width">
        <Details
          rows={[
            ["Record", `Clinical documentation · ${patient} · Version 1`],
            ["Author", "Dr Alex Morgan"],
            [
              "Evidence state",
              state.signed ? "Simulated sign-off recorded" : "Unsigned",
            ],
            ["Authority", "Synthetic walkthrough only · No legal signature"],
          ]}
        />
        <label className="checkbox">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          I reviewed the current record version and its outstanding work.
        </label>
        <Button
          variant="primary"
          disabled={!confirmed || state.signed}
          onClick={() => send({ type: "SIGN", actor: "clinical", confirmed })}
        >
          Simulate sign-off confirmation
        </Button>
        <p className="field-hint">
          This prototype does not authenticate a signer or create a clinical
          signature.
        </p>
      </section>
    </>
  );
}
export function ResultReview({ state, send, go }) {
  return (
    <>
      <PageTitle
        title="Evidence & result review"
        subtitle="Released evidence and clinical acknowledgement are separate."
      />
      <section className="reading-width">
        <Details
          rows={[
            [
              "Report",
              "Synthetic laboratory report · No clinical measurements",
            ],
            [
              "Source",
              `Laboratory services · Original request ${state.request.id}`,
            ],
            ["State", state.request.status],
            ["Clinical review owner", "Dr Alex Morgan · General Medicine"],
          ]}
        />
        <Field label="Interpretation and follow-up">
          <textarea
            rows={5}
            placeholder="Record the interpretation, follow-up and named responsibility"
          />
        </Field>
        <Button
          variant="primary"
          disabled={state.request.status !== "Report released"}
          onClick={() => send({ type: "REVIEW", actor: "clinical" })}
        >
          Record review and follow-up
        </Button>
        <Button onClick={() => go("WF09")}>Return to care</Button>
      </section>
    </>
  );
}
export function EventHistory({ state }) {
  return state.events.length ? (
    <ol className="event-list">
      {state.events.map((e) => (
        <li key={e.sequence}>
          <strong>{e.type.replaceAll("_", " ").toLowerCase()}</strong>
          <span>
            #{e.sequence} · {e.actor} · {e.patient}
          </span>
        </li>
      ))}
    </ol>
  ) : (
    <p>No activity recorded in this synthetic walkthrough.</p>
  );
}
