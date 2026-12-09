import React, { useEffect, useState } from "react";
import { screens } from "./inventory.mjs";
import { actorFor, actorDetails, navTarget, journeys } from "./actors.mjs";
import {
  initial,
  transition,
  readState,
  storageKey,
  caseState,
} from "./model.mjs";
import {
  Button,
  Icon,
  Dialog,
  PageTitle,
  Details,
  Search,
  FormFeedbackContext,
} from "./ui.jsx";
import {
  Worklist,
  PatientBanner,
  CaseView,
  RequestView,
  ServiceDecision,
  Handover,
  Signoff,
  ResultReview,
} from "./Clinical.jsx";
import {
  Institution,
  Services,
  Appointments,
  AuthorityReview,
  StaffWorkspace,
} from "./Institution.jsx";
import {
  initialOrganization,
  currentInstitution,
  organizationChange,
  activeAppointments,
  configurations,
  staff,
} from "./organization.mjs";
import { Laboratory, Science, Recovery, Generic } from "./Specialised.jsx";
import {
  initialHospital,
  hospitalChange as changeHospital,
  transferHospitalCare,
  applyHospitalCareEffects,
} from "./hospital.mjs";
import { prepareWalkthrough } from "./walkthrough.mjs";
import {
  HospitalWork,
  workViews,
  reviewWorkActor,
  workName,
} from "./HospitalWork.jsx";
import {
  initialCare,
  visibleEpisodes,
  careChange as changeCare,
} from "./care.mjs";
import {
  CareArrivals,
  CareCoordination,
  CareWorklist,
  CareEpisode,
} from "./CareFlow.jsx";
const byId = new Map(screens.map((s) => [s.id, s]));
const patientViews = new Set([
  "WF09",
  "WF10",
  "WF11",
  "WF12",
  "WF14",
  "WF19",
  "WF22",
  "WF23",
  "WF29",
  "WF37",
  "WF38",
  "WF42",
  "WF43",
  "CF05",
]);
const navIcons = ["work", "people", "layers", "report", "handover"];
function startingScreen() {
  const id = location.hash.slice(1);
  return byId.has(id) ? id : "WF03";
}
export default function App() {
  const [id, setId] = useState(startingScreen);
  const [state, setState] = useState(() => readState(localStorage));
  const [patient, setPatient] = useState("SYN-001");
  const [guide, setGuide] = useState(false);
  const [guideView, setGuideView] = useState("Journeys");
  const [staffEntry, setStaffEntry] = useState(() => {
    try {
      return (
        JSON.parse(localStorage.getItem("medryon-staff-review-v1")) || null
      );
    } catch {
      return null;
    }
  });
  const [entryPreview, setEntryPreview] = useState(null);
  const [selectedAssignment, selectAssignment] = useState(null);
  const [careEpisodeId, setCareEpisodeId] = useState(() => {
    try {
      return localStorage.getItem("medryon-care-episode") || null;
    } catch {
      return null;
    }
  });
  const [drawer, setDrawer] = useState(false);
  const [handoff, setHandoff] = useState(null);
  const [message, setMessage] = useState("");
  const [formError, setFormError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [note, setNote] = useState(
    () =>
      readState(localStorage).drafts["SYN-001"]?.text ||
      "Synthetic walkthrough: assessment in progress.",
  );
  const [pending, setPending] = useState(null);
  const [previewAppointmentId, onPreviewAppointmentChange] = useState(null);
  const [section, setSection] = useState(null);
  const [workspace, setWorkspace] = useState("General Medicine");
  const [persistWarning, setPersistWarning] = useState(false);
  useEffect(() => {
    const header = document.querySelector(".workspace-header");
    const context = document.querySelector(".tablet-context");
    const measure = () =>
      document.documentElement.style.setProperty(
        "--care-context-top",
        `${header.getBoundingClientRect().height + (getComputedStyle(context).display === "none" ? 0 : context.getBoundingClientRect().height)}px`,
      );
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    observer.observe(context);
    measure();
    return () => observer.disconnect();
  }, []);
  const sourceScreen = byId.get(id);
  const institution = currentInstitution(
    state.organization || initialOrganization(),
  );
  const entryAppointments = staffEntry
    ? staffEntry.institutionId === institution.id
      ? activeAppointments(institution, staffEntry.staffId)
      : []
    : [];
  const care = state.careFlows?.[institution.id] || initialCare();
  const hospital = state.hospitalFlows?.[institution.id] || initialHospital();
  useEffect(() => {
    try {
      localStorage.setItem("medryon-care-episode", careEpisodeId || "");
    } catch {
      setPersistWarning(true);
    }
  }, [careEpisodeId]);
  const entryAppointment = entryAppointments.find(
    (a) => a.id === staffEntry?.assignmentId,
  );
  const s = staffEntry
    ? {
        ...sourceScreen,
        selected: id === "WF35" ? 1 : 0,
        nav: entryAppointment ? ["My work", "Service work"] : [],
        context: "Assigned professional workspace",
      }
    : sourceScreen;
  const actor = actorFor(id);
  const details = actorDetails(s);
  if (actor === "clinical" || actor === "nursing") details[0] = workspace;
  if (!staffEntry && workViews.has(id)) {
    const working = reviewWorkActor(institution, id, previewAppointmentId);
    if (working) {
      details[0] = institution.services.find(
        (s) => s.id === working.serviceId,
      )?.name;
      details[1] = "Separate appointment preview";
      details[2] = workName(institution, working.id);
      details[3] = working.function;
      details[4] = details[2]
        .split(" ")
        .filter((x) => x !== "Dr")
        .map((x) => x[0])
        .slice(0, 2)
        .join("");
    }
  }
  if (staffEntry) {
    details[0] =
      institution.services.find((s) => s.id === entryAppointment?.serviceId)
        ?.name || "Staff access";
    details[1] = "Assigned workspace";
    details[2] = staff.find((p) => p.id === staffEntry.staffId)?.name;
    details[3] = entryAppointment?.function || "Appointment resolution";
    details[4] = "SP";
  }
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    document.querySelector("main")?.focus({ preventScroll: true });
  }, [id, institution.id]);
  useEffect(() => {
    try {
      localStorage.setItem(
        "medryon-staff-review-v1",
        JSON.stringify(staffEntry),
      );
    } catch {
      setPersistWarning(true);
    }
  }, [staffEntry]);
  useEffect(() => {
    if (!drawer) return;
    const previousFocus = document.activeElement;
    const panel = document.querySelector(".sidebar");
    const items = [...panel.querySelectorAll("button")];
    items[0]?.focus();
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setDrawer(false);
      }
      if (e.key === "Tab" && items.length) {
        if (e.shiftKey && document.activeElement === items[0]) {
          e.preventDefault();
          items.at(-1).focus();
        } else if (!e.shiftKey && document.activeElement === items.at(-1)) {
          e.preventDefault();
          items[0].focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = oldOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [drawer]);
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      setPersistWarning(true);
    }
  }, [state]);
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(""), 7000);
    return () => clearTimeout(t);
  }, [message]);
  useEffect(() => {
    const fn = (e) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", fn);
    return () => window.removeEventListener("beforeunload", fn);
  }, [dirty]);
  useEffect(() => {
    const fn = () => {
      const next = location.hash.slice(1);
      if (byId.has(next)) {
        if (dirty) {
          setPending(next);
          history.replaceState(null, "", `#${id}`);
        } else {
          setId(next);
          setSection(null);
        }
      }
    };
    window.addEventListener("hashchange", fn);
    return () => window.removeEventListener("hashchange", fn);
  }, [dirty, id]);
  const send = (e) => {
    try {
      setState(transition(state, { ...e, patient }));
      setMessage(
        e.type === "DRAFT"
          ? "Unsigned draft retained under its original patient and author."
          : e.type === "ACCEPT_SERVICE"
            ? "Service duty accepted. Overall care stays with the referring team."
            : e.type === "ACCEPT_HANDOVER"
              ? "Stated responsibility accepted by the named receiving team."
              : e.type === "SIGN"
                ? "Simulated confirmation recorded. No legal signature created."
                : "Walkthrough state updated.",
      );
      return true;
    } catch (err) {
      setMessage(err.message);
      return false;
    }
  };
  const navigate = (next) => {
    setId(next);
    setSection(null);
    setDrawer(false);
    history.replaceState(null, "", `#${next}`);
    document.querySelector("main")?.scrollTo(0, 0);
    if (next === "WF39")
      setState((prev) =>
        transition(prev, { type: "REVOKE", actor: "reviewer" }),
      );
  };
  const go = (next) => {
    if (!byId.has(next)) return;
    if (dirty) {
      setPending(next);
      return;
    }
    if (
      actorFor(next) !== actor &&
      !["WF01", "WF02", "WF35", "WF39"].includes(next)
    ) {
      setHandoff(next);
      return;
    }
    navigate(next);
  };
  const save = () => {
    try {
      const next = transition(state, {
        type: "DRAFT",
        actor: "clinical",
        patient,
        text: note,
      });
      setState(next);
      setDirty(false);
      setMessage(
        "Unsigned draft retained under its original patient and author.",
      );
      return true;
    } catch (e) {
      setMessage(e.message);
      return false;
    }
  };
  const choosePatient = (p) => {
    setPatient(p);
    setNote(
      state.drafts[p]?.text || "Synthetic walkthrough: assessment in progress.",
    );
  };
  const orgChange = (e) => {
    try {
      setFormError("");
      if (
        e.type === "ASSIGNMENT_END" &&
        hospital.items.some(
          (w) =>
            Object.values(w.owners).includes(e.id) && w.status !== "Resolved",
        )
      )
        throw Error(
          "Unresolved workflow responsibilities remain. Reassign or resolve them before ending this appointment.",
        );
      if (
        e.type === "ASSIGNMENT_END" &&
        care.episodes.some(
          (r) =>
            r.owner === e.id ||
            r.team.some((t) => t.assignmentId === e.id) ||
            [...r.consultations, ...r.transfers].some(
              (o) =>
                o.receiver === e.id &&
                ["Offered", "Accepted"].includes(o.status),
            ),
        )
      )
        throw Error(
          "Allocated care or pending service work remains. Arrange accepted handover and resolve the remaining duties first.",
        );
      if (
        ["SERVICE_SUSPEND", "SERVICE_REVIEW"].includes(e.type) &&
        hospital.items.some(
          (w) =>
            w.status !== "Resolved" &&
            Object.values(w.owners).some(
              (id) =>
                institution.assignments.find((a) => a.id === id)?.serviceId ===
                e.id,
            ),
        )
      )
        throw Error(
          "This service has unresolved workflow responsibilities. Resolve or reassign them first.",
        );
      if (
        ["SERVICE_SUSPEND", "SERVICE_REVIEW"].includes(e.type) &&
        care.episodes.some((r) => r.serviceId === e.id) &&
        (e.type === "SERVICE_SUSPEND" ||
          institution.services.find((s) => s.id === e.id)?.draft?.delivery !==
            "On site")
      )
        throw Error(
          "This service still owns patient or service work. Retain availability until responsibilities are resolved.",
        );
      setState({
        ...state,
        organization: organizationChange(
          state.organization || initialOrganization(),
          e,
        ),
      });
      setMessage(
        "Synthetic decision retained with its original scope and history.",
      );
      return true;
    } catch (error) {
      setFormError(error.message);
      setMessage(error.message);
      return false;
    }
  };
  const chooseConfiguration = (config) => {
    if (dirty) {
      setMessage(
        "Save the original clinical draft before changing review institution.",
      );
      return;
    }
    const organization = state.organization || initialOrganization();
    const clinicalKeys = [
      "drafts",
      "request",
      "handover",
      "signed",
      "cases",
      "forms",
      "events",
      "revoked",
    ];
    const archive = {
      ...(state.reviewInstitutions || {}),
      [organization.selected]: Object.fromEntries(
        clinicalKeys.map((k) => [k, state[k]]),
      ),
    };
    const next = archive[config] || initial();
    setState({
      ...state,
      ...Object.fromEntries(clinicalKeys.map((k) => [k, next[k]])),
      organization: { ...organization, selected: config },
      reviewInstitutions: archive,
    });
    setStaffEntry(null);
    setCareEpisodeId(null);
    setPatient("SYN-001");
    setNote(
      next.drafts["SYN-001"]?.text ||
        "Synthetic walkthrough: assessment in progress.",
    );
    setGuide(false);
    navigate("WF03");
  };
  const enterStaff = (person) => {
    const appointments = activeAppointments(institution, person);
    setStaffEntry({
      institutionId: institution.id,
      staffId: person,
      assignmentId: appointments.length === 1 ? appointments[0].id : null,
    });
    setEntryPreview(null);
    navigate(
      appointments.length > 1
        ? "WF02"
        : appointments.length === 1
          ? "WF08"
          : "WF01",
    );
  };
  const scoped = caseState(state, patient);
  const careChange = (event) => {
    try {
      if (state.revoked)
        throw Error(
          "This working context is unavailable; original work is retained.",
        );
      const next = changeCare(care, institution, {
        ...event,
        institutionId: institution.id,
        operationId: crypto.randomUUID(),
      });
      let nextHospital = hospital;
      for (const episode of next.episodes) {
        const old = care.episodes.find((e) => e.id === episode.id);
        if (old?.owner && old.owner !== episode.owner)
          nextHospital = transferHospitalCare(
            nextHospital,
            institution,
            episode.id,
            old.owner,
            episode.owner,
          );
      }
      setState((prev) => ({
        ...prev,
        careFlows: { ...prev.careFlows, [institution.id]: next },
        hospitalFlows: {
          ...prev.hospitalFlows,
          [institution.id]: nextHospital,
        },
      }));
      setFormError("");
      if (event.type !== "DRAFT")
        setMessage(
          "Synthetic care decision retained under its original institution and episode.",
        );
      return true;
    } catch (error) {
      setFormError(error.message);
      setMessage(error.message);
      return false;
    }
  };
  const hospitalChange = (event) => {
    try {
      if (state.revoked)
        throw Error(
          "This working context is unavailable; original work is retained.",
        );
      const next = changeHospital(hospital, care, institution, {
        ...event,
        institutionId: institution.id,
        operationId: crypto.randomUUID(),
      });
      const nextCare = applyHospitalCareEffects(
        hospital,
        next,
        care,
        institution,
      );
      setState((prev) => ({
        ...prev,
        careFlows: { ...prev.careFlows, [institution.id]: nextCare },
        hospitalFlows: { ...prev.hospitalFlows, [institution.id]: next },
      }));
      setFormError("");
      if (event.type !== "DRAFT")
        setMessage(
          "Synthetic workflow decision retained with original evidence and responsibility.",
        );
      return true;
    } catch (error) {
      setFormError(error.message);
      setMessage(error.message);
      return false;
    }
  };
  const prepareDemo = () => {
    try {
      const next = prepareWalkthrough(
        state.organization || initialOrganization(),
        care,
        hospital,
      );
      setState((prev) => ({
        ...prev,
        organization: next.organization,
        careFlows: { ...prev.careFlows, [institution.id]: next.care },
        hospitalFlows: {
          ...prev.hospitalFlows,
          [institution.id]: next.hospital,
        },
      }));
      setCareEpisodeId(next.episodeId);
      setMessage(
        "Synthetic whole-hospital appointments and one allocated patient added. Existing work retained.",
      );
    } catch (error) {
      setMessage(error.message);
    }
  };
  const common = {
    hospital,
    hospitalChange,
    prepareDemo,
    previewAppointmentId,
    onPreviewAppointmentChange,
    care,
    careChange,
    s,
    section,
    institution,
    orgChange,
    previewStaff: setEntryPreview,
    selectedAssignment,
    selectAssignment,
    onConfigurations: () => {
      setGuideView("Institution setups");
      setGuide(true);
    },
    state: scoped,
    send,
    go,
    onDraft: (values) => {
      setState((prev) => ({ ...prev, forms: { ...prev.forms, [id]: values } }));
      setMessage("Local walkthrough draft retained.");
    },
    notify: setMessage,
    patient,
    note,
    setNote: (v) => {
      setNote(v);
      setDirty(true);
    },
    save,
    dirty,
    setPatient: choosePatient,
  };
  const protectedHidden =
    state.revoked && !["WF01", "WF02", "WF35", "WF39"].includes(id);
  let content;
  if (staffEntry && protectedHidden)
    content = (
      <>
        <PageTitle title="Working access has changed" />
        <p>
          Protected care content is hidden. Original drafts and responsibilities
          remain available for authorised recovery.
        </p>
      </>
    );
  else if (
    staffEntry &&
    entryAppointment &&
    ["WF09", "WF42", "WF22", "WF37"].includes(id)
  )
    content = (
      <>
        <CareEpisode
          key={`${institution.id}-${careEpisodeId}-${entryAppointment.id}`}
          {...common}
          episodeId={careEpisodeId}
          appointment={entryAppointment}
        />
        {visibleEpisodes(care, institution, entryAppointment.id).some(
          (e) => e.id === careEpisodeId,
        ) && (
          <HospitalWork
            key={`work-${institution.id}-${careEpisodeId}-${entryAppointment.id}`}
            {...common}
            episodeId={careEpisodeId}
            appointment={entryAppointment}
          />
        )}
      </>
    );
  else if (staffEntry && entryAppointment && workViews.has(id))
    content = (
      <HospitalWork key={id} {...common} appointment={entryAppointment} />
    );
  else if (staffEntry && !["WF01", "WF02", "WF08"].includes(id))
    content = (
      <>
        <PageTitle title="Outside this appointment" />
        <p>
          This view is outside the selected appointment. Return to allocated
          work to open an authorised episode.
        </p>
      </>
    );
  else if (staffEntry && id === "WF02")
    content = (
      <>
        <PageTitle
          title="Your assigned workspaces"
          subtitle="Only current approved appointments in this institution appear."
        />
        <section className="assigned-list">
          {entryAppointments.map((a) => (
            <button
              key={a.id}
              onClick={() => {
                setStaffEntry({ ...staffEntry, assignmentId: a.id });
                navigate("WF08");
              }}
            >
              <strong>
                {institution.services.find((s) => s.id === a.serviceId)?.name}
              </strong>
              <span>
                {a.function} · {a.start} to {a.end}
              </span>
              <Icon />
            </button>
          ))}
        </section>
      </>
    );
  else if (staffEntry)
    content = (
      <StaffWorkspace
        institution={institution}
        person={staffEntry.staffId}
        appointment={entryAppointment}
        onChoose={() => navigate("WF02")}
      >
        {entryAppointment && (
          <>
            <CareWorklist
              {...common}
              appointment={entryAppointment}
              openEpisode={(episodeId) => {
                setCareEpisodeId(episodeId);
                navigate("WF09");
              }}
            />
            <HospitalWork
              {...common}
              s={{ ...s, id: "WF35", title: "My service responsibilities" }}
              appointment={entryAppointment}
            />
          </>
        )}
      </StaffWorkspace>
    );
  else if (protectedHidden || id === "WF39" || id === "WF01")
    content = (
      <>
        <PageTitle
          title={
            id === "WF01" ? "Workspace access" : "Working access has changed"
          }
        />
        <section className="access-state">
          <Icon name="shield" size={40} />
          <h2>
            {id === "WF01"
              ? "No active workspace assignment"
              : "This working context is unavailable"}
          </h2>
          <p>
            {id === "WF01"
              ? "Your hospital workforce team manages department and service appointments."
              : "Protected content is hidden. Drafts and outstanding duties are retained for authorised recovery."}
          </p>
          <Button
            onClick={() =>
              setMessage(
                "Design walkthrough: the workforce support route would open here. No message has been sent.",
              )
            }
          >
            Contact workforce support
          </Button>
        </section>
      </>
    );
  else if (id === "WF02")
    content = (
      <>
        <PageTitle
          title="Staff entry review"
          subtitle="Select a synthetic workforce identity to resolve its actual appointments."
        />
        <section className="assigned-list">
          {staff.map((p) => (
            <button key={p.id} onClick={() => setEntryPreview(p.id)}>
              <strong>{p.name}</strong>
              <span>
                {activeAppointments(institution, p.id).length} active
                workspace(s)
              </span>
              <Icon />
            </button>
          ))}
        </section>
      </>
    );
  else if (id === "WF03") content = <Institution {...common} />;
  else if (id === "WF04") content = <Services {...common} />;
  else if (id === "WF05") content = <Appointments {...common} />;
  else if (id === "WF06")
    content = (
      <AuthorityReview
        key={`${institution.id}-${selectedAssignment}`}
        {...common}
      />
    );
  else if (["WF40", "WF41"].includes(id))
    content = <CareArrivals {...common} />;
  else if (id === "WF07") content = <CareCoordination {...common} />;
  else if (id === "WF08" || id === "CF02")
    content = (
      <>
        <PageTitle
          title="Professional work review"
          subtitle="Open an approved appointment to inspect its allocated patient and service duties."
        />
        <section className="assigned-list">
          {staff.map((p) => (
            <button key={p.id} onClick={() => setEntryPreview(p.id)}>
              <strong>{p.name}</strong>
              <span>
                {activeAppointments(institution, p.id).length} approved
                workspace(s)
              </span>
            </button>
          ))}
        </section>
      </>
    );
  else if (["WF09", "WF42", "WF22", "WF37"].includes(id))
    content = (
      <>
        <PageTitle
          title={s.title}
          subtitle="Enter an approved working appointment to open its allocated episodes and named offers."
        />
        <section className="assigned-list">
          {staff
            .filter((p) => activeAppointments(institution, p.id).length)
            .map((p) => (
              <button key={p.id} onClick={() => setEntryPreview(p.id)}>
                <strong>{p.name}</strong>
                <span>
                  Review only this person's approved appointments and allocated
                  work
                </span>
              </button>
            ))}
        </section>
        {!institution.walkthroughPrepared && (
          <Button onClick={prepareDemo}>
            Prepare whole-hospital walkthrough
          </Button>
        )}
      </>
    );
  else if (workViews.has(id)) content = <HospitalWork key={id} {...common} />;
  else content = <Generic key={id} {...common} />;
  return (
    <FormFeedbackContext.Provider
      value={{ error: formError, clear: () => setFormError("") }}
    >
      <a className="skip-link" href="#main-work">
        Skip to current work
      </a>
      <div className="app-shell">
        <aside
          className={`sidebar ${drawer ? "open" : ""}`}
          role={drawer ? "dialog" : undefined}
          aria-modal={drawer ? true : undefined}
          aria-label="Assigned workspace navigation"
        >
          {drawer && (
            <Button
              variant="icon drawer-close"
              aria-label="Close workspace navigation"
              onClick={() => setDrawer(false)}
            >
              <Icon name="close" />
            </Button>
          )}
          <div className="brand">
            medryon<span>.</span>
          </div>
          <div className="institution-name">{institution.name}</div>
          <div className="sidebar-context">{details[0]}</div>
          <nav>
            {s.nav.map((label, i) => (
              <button
                key={label}
                className={
                  section === label || (!section && (s.selected || 0) === i)
                    ? "selected"
                    : ""
                }
                onClick={() => {
                  const to = staffEntry
                    ? i === 0
                      ? "WF08"
                      : "WF35"
                    : navTarget(s, label, i);
                  if (to) go(to);
                  else {
                    setSection(label);
                    setDrawer(false);
                  }
                }}
              >
                <Icon
                  name={
                    actor === "admin"
                      ? ["building", "layers", "people", "box", "shield"][i]
                      : navIcons[i]
                  }
                />
                <span>{label}</span>
              </button>
            ))}
          </nav>
          <div className="staff">
            <span className="avatar">{details[4]}</span>
            <div>
              <strong>{details[2]}</strong>
              <small>{details[3]}</small>
            </div>
          </div>
        </aside>
        {drawer && (
          <button
            className="drawer-backdrop"
            aria-label="Close navigation"
            onClick={() => setDrawer(false)}
          />
        )}
        <div className="workspace">
          <header className="workspace-header">
            <Button
              variant="icon menu-button"
              aria-label={drawer ? "Close navigation" : "Open navigation"}
              onClick={() => setDrawer(!drawer)}
            >
              <Icon name="menu" />
            </Button>
            <div className="tablet-brand">
              medryon<span>.</span>
            </div>
            <div className="header-context">
              <strong>{details[0]}</strong>
              <span>{details[1]}</span>
            </div>
            <div className="header-meta">
              <span>Synthetic review</span>
              <span className="avatar">{details[4]}</span>
            </div>
          </header>
          <div className="tablet-context">
            {details[0]} · {details[1]}
          </div>
          <main
            id="main-work"
            tabIndex={-1}
            key={id}
            className={
              id === "WF09"
                ? "has-actions"
                : id === "WF08"
                  ? "clinical-work"
                  : ""
            }
          >
            {persistWarning && (
              <p role="alert" className="warning">
                Local storage unavailable. Keep this page open to retain
                walkthrough work.
              </p>
            )}
            {content}
            {!["WF01", "WF02", "WF03", "WF08", "WF09", "WF04", "WF39"].includes(
              id,
            ) &&
              !staffEntry &&
              !protectedHidden && (
                <section className="related-work">
                  <h2>Related work</h2>
                  <div>
                    {s.links.map(([to, label]) => (
                      <Button key={to} variant="text" onClick={() => go(to)}>
                        {label}
                        <Icon size={16} />
                      </Button>
                    ))}
                  </div>
                </section>
              )}
            <footer className="page-footer">
              Design prototype · Synthetic data
            </footer>
          </main>
        </div>
      </div>
      <div className="review-strip">
        <span>
          Design review{" "}
          <span className="review-detail">
            · {id} · {s.area}
          </span>
        </span>
        <button
          onClick={() => {
            setGuideView("Journeys");
            setGuide(true);
          }}
        >
          Journey guide
          <Icon size={16} />
        </button>
      </div>
      {message && (
        <div role="status" className="toast">
          <Icon name="check" />
          <span>{message}</span>
          <button
            aria-label="Dismiss notification"
            onClick={() => setMessage("")}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
      )}
      {guide && (
        <Guide
          prepareDemo={prepareDemo}
          demoPrepared={!!institution.walkthroughPrepared}
          staffReview={!!staffEntry}
          exitStaffReview={() => {
            setStaffEntry(null);
            setGuide(false);
            navigate("WF03");
          }}
          initialView={guideView}
          selectedConfiguration={institution.id}
          chooseConfiguration={chooseConfiguration}
          current={id}
          state={state}
          navigate={(next) => {
            setGuide(false);
            go(next);
          }}
          close={() => setGuide(false)}
          restore={() => {
            setState((prev) =>
              transition(prev, { type: "RESTORE", actor: "reviewer" }),
            );
            setMessage("Synthetic appointment restored for design review.");
          }}
          reset={() => {
            setStaffEntry(null);
            setState(initial());
            setDirty(false);
            setNote("Synthetic walkthrough: assessment in progress.");
            setPatient("SYN-001");
            setMessage("Synthetic walkthrough restarted.");
          }}
          uncertain={() => {
            try {
              setState(
                transition(state, {
                  type: "REQUEST",
                  actor: "clinical",
                  question: "Synthetic diagnostic question",
                  uncertain: true,
                }),
              );
              setMessage(
                "Unconfirmed delivery prepared. Inspect Unresolved work & recovery.",
              );
            } catch (e) {
              setMessage(e.message);
            }
          }}
        />
      )}
      {entryPreview && (
        <Dialog
          title="Preview staff entry"
          onClose={() => setEntryPreview(null)}
        >
          <p>
            Separate synthetic identity ·{" "}
            {staff.find((p) => p.id === entryPreview)?.name}
          </p>
          <p>
            Entry resolves only current approved appointments. Professional
            privileges and allocated duties remain separate.
          </p>
          <Button variant="primary" onClick={() => enterStaff(entryPreview)}>
            Open staff entry preview
          </Button>
        </Dialog>
      )}
      {handoff && (
        <Dialog title="Preview the next actor" onClose={() => setHandoff(null)}>
          <p>This step belongs to a separate working appointment.</p>
          <Details
            rows={[
              ["Next view", byId.get(handoff).title],
              ["Acting appointment", byId.get(handoff).role],
              ["Working context", actorDetails(byId.get(handoff))[0]],
            ]}
          />
          <p className="field-hint">
            This is a design-review transition. It does not change the current
            practitioner's permissions.
          </p>
          <Button
            variant="primary"
            onClick={() => {
              setStaffEntry(null);
              navigate(handoff);
              setHandoff(null);
            }}
          >
            Open separate actor preview
          </Button>
        </Dialog>
      )}
      {pending && (
        <Dialog
          title="Keep your unsigned work"
          onClose={() => setPending(null)}
        >
          <p>
            Save this draft under {patient} and its original author before
            leaving.
          </p>
          <Button onClick={() => setPending(null)}>Keep editing</Button>
          <Button
            variant="primary"
            onClick={() => {
              if (save()) {
                const to = pending;
                setPending(null);
                if (actorFor(to) !== actor) setHandoff(to);
                else navigate(to);
              }
            }}
          >
            Save draft and continue
          </Button>
        </Dialog>
      )}
    </FormFeedbackContext.Provider>
  );
}
function Guide({
  prepareDemo,
  demoPrepared,
  staffReview,
  exitStaffReview,
  initialView,
  selectedConfiguration,
  chooseConfiguration,
  current,
  state,
  navigate,
  close,
  restore,
  reset,
  uncertain,
}) {
  const [view, setView] = useState(initialView || "Journeys");
  const [query, setQuery] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);
  return (
    <Dialog title="Whole-hospital journey guide" onClose={close} wide>
      <p className="guide-intro">
        Reviewer controls · Each actor preview has a separate appointment. This
        guide is outside the practitioner interface.
      </p>
      {!demoPrepared && (
        <p>
          <Button onClick={prepareDemo}>
            Prepare whole-hospital walkthrough
          </Button>
        </p>
      )}
      {staffReview && (
        <p>
          <Button onClick={exitStaffReview}>Leave staff entry review</Button>
        </p>
      )}
      <div className="segments">
        <button
          className={view === "Journeys" ? "active" : ""}
          onClick={() => setView("Journeys")}
        >
          Journeys
        </button>
        <button
          className={view === "All views" ? "active" : ""}
          onClick={() => setView("All views")}
        >
          All 47 views
        </button>
        <button
          className={view === "Recovery" ? "active" : ""}
          onClick={() => setView("Recovery")}
        >
          Recovery scenarios
        </button>
        <button
          className={view === "Institution setups" ? "active" : ""}
          onClick={() => setView("Institution setups")}
        >
          Institution setups
        </button>
      </div>
      {view === "Institution setups" ? (
        <section>
          <h3>Review separate institution configurations</h3>
          <p>
            These are isolated synthetic institutions. Selecting one changes the
            review scenario, not a practitioner's appointment.
          </p>
          <div className="configuration-options">
            {configurations.map((c) => (
              <button
                key={c.id}
                aria-pressed={c.id === selectedConfiguration}
                onClick={() => chooseConfiguration(c.id)}
              >
                <strong>{c.name}</strong>
                <span>{c.description}</span>
              </button>
            ))}
          </div>
        </section>
      ) : view === "Journeys" ? (
        <div className="journey-list">
          {journeys.map(([title, ids]) => (
            <section key={title}>
              <h3>{title}</h3>
              <div>
                {ids.map((id) => (
                  <button
                    key={id}
                    aria-current={current === id ? "page" : undefined}
                    onClick={() => navigate(id)}
                  >
                    <span>{id}</span>
                    {byId.get(id).title}
                    <Icon size={16} />
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : view === "All views" ? (
        <>
          <Search
            value={query}
            onChange={setQuery}
            placeholder="Find a view or professional profile"
          />
          <div className="catalogue">
            {screens
              .filter((s) =>
                [s.id, s.title, s.area, ...s.profiles]
                  .join(" ")
                  .toLowerCase()
                  .includes(query.toLowerCase()),
              )
              .map((s) => (
                <button key={s.id} onClick={() => navigate(s.id)}>
                  <span>
                    {s.id} · {s.area}
                  </span>
                  <strong>{s.title}</strong>
                  <small>{s.role}</small>
                </button>
              ))}
          </div>
        </>
      ) : (
        <section>
          <h3>Review interruption and recovery</h3>
          <p>
            No network call or physical action is performed by this prototype.
          </p>
          <div className="recovery-controls">
            <Button onClick={() => navigate("WF39")}>
              Preview revoked access
            </Button>
            <Button onClick={restore} disabled={!state.revoked}>
              Restore synthetic appointment
            </Button>
            <Button
              onClick={uncertain}
              disabled={state.request.status !== "Draft"}
            >
              Prepare unconfirmed delivery
            </Button>
            <Button onClick={() => navigate("WF35")}>
              Open unresolved work
            </Button>
          </div>
          <hr />
          {confirmReset ? (
            <>
              <p>
                Restart the synthetic walkthrough? This clears only this
                prototype's local sample state.
              </p>
              <Button onClick={() => setConfirmReset(false)}>Cancel</Button>
              <Button
                onClick={() => {
                  reset();
                  setConfirmReset(false);
                }}
              >
                Restart synthetic walkthrough
              </Button>
            </>
          ) : (
            <Button onClick={() => setConfirmReset(true)}>
              Restart walkthrough…
            </Button>
          )}
        </section>
      )}
    </Dialog>
  );
}
