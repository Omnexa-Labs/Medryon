import React, { useState } from "react";
import {
  Button,
  Badge,
  PageTitle,
  Details,
  Field,
  Search,
  Tabs,
  Icon,
} from "./ui.jsx";
import { EventHistory } from "./Clinical.jsx";
export function Laboratory({ s, state, send, go }) {
  const [check, setCheck] = useState(false);
  return (
    <>
      <PageTitle
        title={
          s.id === "CF03"
            ? "Independent diagnostic work"
            : s.id === "WF15"
              ? "Laboratory service work"
              : s.id === "WF18"
                ? "Diagnostic reporting & verification"
                : "Specimen & analytical workbench"
        }
        subtitle="Original specimen and request stay with the analytical work."
      />
      <div className="two-column">
        <section>
          <Details
            rows={[
              ["Request", state.request.id],
              [
                "Specimen",
                `SYN-L${state.request.patient.slice(-3)} · ${state.request.patient}`,
              ],
              ["Service state", state.request.status],
              ["Clinical care owner", state.handover.owner],
              [
                "Laboratory owner",
                state.request.serviceOwner || "Awaiting service acceptance",
              ],
            ]}
          />
          <Tabs
            items={["Specimen", "Analysis & QC", "Reporting"]}
            selected={
              s.id === "WF18"
                ? "Reporting"
                : s.id === "WF16"
                  ? "Analysis & QC"
                  : "Specimen"
            }
            onSelect={(x) =>
              go(
                x === "Reporting"
                  ? "WF18"
                  : x === "Analysis & QC"
                    ? "WF16"
                    : "WF15",
              )
            }
          />
          <Field
            label={
              s.id === "WF18"
                ? "Report text"
                : "Analytical / quality-control notes"
            }
          >
            <textarea
              rows={6}
              placeholder="Synthetic walkthrough only. No clinical measurements or results are generated."
            />
          </Field>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={check}
              onChange={(e) => setCheck(e.target.checked)}
            />
            Required specimen, analytical evidence and review checks completed
            in this walkthrough.
          </label>
          <div className="inline-actions">
            <Button onClick={() => go("WF36")}>
              Review service acceptance
            </Button>
            <Button
              variant="primary"
              disabled={!check || state.request.status !== "Accepted"}
              onClick={() => send({ type: "RELEASE", actor: "laboratory" })}
            >
              Release synthetic report
            </Button>
            {state.request.status === "Report released" && (
              <Button onClick={() => go("WF11")}>
                Preview clinical recipient
              </Button>
            )}
          </div>
        </section>
        <aside className="detail-rail">
          <h2>Verification</h2>
          <Badge>{state.request.status}</Badge>
          <p>
            Analysis, report verification, delivery and clinical review are
            separate responsibilities.
          </p>
          <Details
            rows={[
              ["Evidence source", "Original specimen / acquisition"],
              ["Report version", "Synthetic version 1"],
              ["Recipient", "Named referring clinical owner"],
            ]}
          />
        </aside>
      </div>
    </>
  );
}
export function Science({ s, notify, state, onDraft }) {
  const [tab, setTab] = useState(s.nav[0]);
  const [saved, setSaved] = useState(false);
  const [values, setValues] = useState(state.forms[s.id] || {});
  return (
    <>
      <PageTitle title={s.title} subtitle={s.context} />
      <Tabs items={s.nav} selected={tab} onSelect={setTab} />
      <div className="two-column">
        <section>
          <h2>{tab}</h2>
          <div className="science-stage">
            <Icon name="flask" size={36} />
            <h3>
              {s.id === "WF29"
                ? "No approved planning source loaded"
                : s.id === "WF31"
                  ? "No approved dataset loaded"
                  : "Prepare the scoped workspace"}
            </h3>
            <p>
              {s.id === "WF29"
                ? "Select an approved case, intended use and validated model before any planning run."
                : "Source, purpose, permissions and version history remain attached to every session."}
            </p>
          </div>
          <Field label="Purpose / research question">
            <textarea
              rows={4}
              placeholder="Describe the approved purpose for this synthetic walkthrough"
              value={values.question || ""}
              onChange={(e) =>
                setValues({ ...values, question: e.target.value })
              }
            />
          </Field>
          <div className="inline-actions">
            <Button
              variant="primary"
              onClick={() => {
                setSaved(true);
                onDraft(values);
              }}
            >
              Save planning draft
            </Button>
            <span>
              {saved
                ? "Draft retained"
                : "No clinical or simulated output generated"}
            </span>
          </div>
        </section>
        <aside className="detail-rail">
          <h2>Source & intended use</h2>
          <Details
            rows={[
              [
                "Data purpose",
                s.id === "WF29"
                  ? "Approved patient-specific planning"
                  : "Educational / research scope",
              ],
              ["Source", "Not loaded"],
              ["Validation", "Required for intended use"],
              ["Output status", "Hypothetical until reviewed"],
              ["MedMD availability", "Not connected in this prototype"],
            ]}
          />
          <p>
            Clinical records, simulations and research artifacts retain separate
            provenance. Care can continue while scientific services are
            unavailable.
          </p>
        </aside>
      </div>
    </>
  );
}
export function Recovery({ s, state, send, go }) {
  return (
    <>
      <PageTitle
        title={s.title}
        subtitle="Original outcomes and outstanding duties stay accountable."
      />
      <section className="reading-width">
        <Details
          rows={[
            [
              "Protected drafts",
              `${Object.keys(state.drafts).length} original patient draft(s) retained`,
            ],
            ["Request delivery", state.request.status],
            ["Current responsibility", state.handover.owner],
            [
              "Physical action outcome",
              "Not assumed from a missing acknowledgement",
            ],
          ]}
        />
        {state.request.status === "Delivery unconfirmed" &&
          (s.id === "WF27" ? (
            <Button
              variant="primary"
              onClick={() => send({ type: "RECONCILE", actor: "technical" })}
            >
              Reconcile original delivery
            </Button>
          ) : (
            <Button onClick={() => go("WF27")}>
              Request delivery reconciliation
            </Button>
          ))}
        <h2>Prototype activity</h2>
        <EventHistory state={state} />
      </section>
    </>
  );
}
export function Generic({ s, notify, go, state, onDraft }) {
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState(s.nav[s.selected || 0] || "Current work");
  const [saved, setSaved] = useState(false);
  const [values, setValues] = useState(state.forms[s.id] || {});
  return (
    <>
      <PageTitle title={s.title} subtitle={s.context} />
      {s.rows ? (
        <>
          <div className="list-tools">
            <Tabs
              items={["Current work", "History"]}
              selected={tab === "History" ? "History" : "Current work"}
              onSelect={setTab}
            />
            <Search
              value={query}
              onChange={setQuery}
              placeholder="Find a work item"
            />
          </div>
          {tab === "History" ? (
            <section>
              <h2>Local activity</h2>
              <p>
                {saved
                  ? "A walkthrough draft was retained."
                  : "No completed activity recorded in this walkthrough."}
              </p>
            </section>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    {(s.heads || ["Work item", "Scope / responsibility"]).map(
                      (x) => (
                        <th key={x}>{x}</th>
                      ),
                    )}
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {s.rows
                    .filter((r) =>
                      r.join(" ").toLowerCase().includes(query.toLowerCase()),
                    )
                    .map((r, i) => (
                      <tr key={i}>
                        {r.map((x, n) => (
                          <td key={n}>{n === 0 ? <strong>{x}</strong> : x}</td>
                        ))}
                        <td>
                          <Button
                            onClick={() =>
                              s.links?.[0]
                                ? go(s.links[0][0])
                                : notify(
                                    "Selected item retained in its original context.",
                                  )
                            }
                          >
                            Open
                          </Button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <div className="two-column">
          <section>
            {(
              s.fields || [
                [
                  "Current work",
                  "Record the scoped evidence and next responsible owner",
                ],
                [
                  "Supporting evidence",
                  "Retain source, author and record version",
                ],
              ]
            ).map(([label, hint], i) => (
              <Field key={label} label={label}>
                {i === 0 ? (
                  <input
                    placeholder={hint}
                    value={values[label] || ""}
                    onChange={(e) =>
                      setValues({ ...values, [label]: e.target.value })
                    }
                  />
                ) : (
                  <textarea
                    rows={3}
                    placeholder={hint}
                    value={values[label] || ""}
                    onChange={(e) =>
                      setValues({ ...values, [label]: e.target.value })
                    }
                  />
                )}
              </Field>
            ))}
            <div className="inline-actions">
              <Button
                variant="primary"
                onClick={() => {
                  setSaved(true);
                  onDraft(values);
                }}
              >
                Save walkthrough draft
              </Button>
              {saved && <Badge>Draft retained</Badge>}
            </div>
          </section>
          <aside className="detail-rail">
            <h2>Working context</h2>
            <Details
              rows={
                s.side || [
                  ["Appointment", s.role],
                  ["Scope", s.context],
                  ["Completion", "Required review remains separate"],
                ]
              }
            />
          </aside>
        </div>
      )}
    </>
  );
}
