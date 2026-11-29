// FacilityOS browser journey: registration -> triage -> consultation -> signing -> laboratory -> prescribing.
// Drives the real web workspace of a running SYNTHETIC demo stack (make demo-up) through the user
// interface only; every write is a click or typing, never a direct API call. Each run registers its
// own synthetic patient, so it can be repeated on one stack. Never point it at clinical data.
//
// playwright-core is deliberately not a dependency of this repository. Copy this file into a
// scratch directory outside the checkout that has it installed and run it there:
//   mkdir /tmp/journey && cd /tmp/journey && npm init -y && npm install playwright-core
//   cp <checkout>/scripts/demo/browser_journey.mjs . && \
//     VIEWPORT=tablet-portrait OUT=out node browser_journey.mjs
// It uses the system Chrome (CHROME=/path/to/chrome overrides /usr/bin/google-chrome).
// Usage: VIEWPORT=desktop|tablet-landscape|tablet-portrait OUT=<dir> [BASE=http://127.0.0.1:3005] node browser_journey.mjs
// Exit codes: 0 journey complete and no layout findings; 2 journey complete with layout findings;
//             1 a journey step could not be completed; 3 demo sign-in refused (for example an expired token).
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";

const BASE = process.env.BASE || "http://127.0.0.1:3005";
const VIEWPORT = process.env.VIEWPORT || "desktop";
const OUT = process.env.OUT || "./journey-out";
const SIZES = {
  desktop: { width: 1440, height: 900, touch: false },
  "tablet-landscape": { width: 1024, height: 768, touch: true },
  "tablet-portrait": { width: 768, height: 1024, touch: true },
};
const size = SIZES[VIEWPORT];
if (!size) {
  console.error(`Unknown VIEWPORT ${VIEWPORT}`);
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });

// A fresh synthetic person per run. Letters only in the name so earlier runs do not look similar.
const stamp = Date.now();
const letters = (n) => [...String(n)].map((d) => "abcdefghij"[Number(d)]).join("");
const tail = letters(String(stamp).slice(-8));
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const patient = {
  name: `${cap(tail.slice(0, 4))} ${cap(tail.slice(4))}synth`,
  mrn: `JRN-${stamp}`,
};
const noteText = `Synthetic journey note ${stamp}. Sore throat for two days, no fever. Plan: symptomatic care.`;
const testName = `Journey FBC ${String(stamp).slice(-6)}`;
const medicine = `Journeycillin${String(stamp).slice(-5)}`;

const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: true });
const context = await browser.newContext({
  viewport: { width: size.width, height: size.height },
  hasTouch: size.touch,
});
const page = await context.newPage();
page.setDefaultTimeout(20000);

const steps = [];
let bucket = { httpErrors: [], consoleErrors: [] };
page.on("console", (m) => {
  if (m.type() !== "error") return;
  const from = m.location()?.url;
  bucket.consoleErrors.push(`${m.text().slice(0, 300)}${from ? ` [${from.replace(BASE, "")}]` : ""}`);
});
page.on("pageerror", (e) => bucket.consoleErrors.push(`pageerror: ${String(e.message).slice(0, 300)}`));
page.on("response", (r) => {
  if (r.status() >= 400) {
    const u = new URL(r.url());
    const target = bucket.httpErrors;
    const line = `${r.request().method()} ${u.pathname}${u.search} ${r.status()}`;
    target.push(line);
    // Keep the server's reason beside the status when it can still be read.
    r.text().then((body) => {
      const at = target.indexOf(line);
      if (at >= 0 && body && !/^\s*</.test(body)) target[at] = `${line} ${body.replace(/\s+/g, " ").slice(0, 160)}`;
    }).catch(() => {});
  }
});

// "networkidle" is a one-off event of the first navigation, so quiet is measured here:
// no request in flight for 400 ms (bounded, in case something polls).
const flying = new Set();
let lastTraffic = Date.now();
const landed = (r) => {
  flying.delete(r);
  lastTraffic = Date.now();
};
page.on("request", (r) => {
  flying.add(r);
  lastTraffic = Date.now();
});
page.on("requestfinished", landed);
page.on("requestfailed", landed);
const settle = async () => {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline && (flying.size || Date.now() - lastTraffic < 400)) await page.waitForTimeout(50);
  await page.waitForTimeout(150);
};

async function overflowCheck() {
  return page.evaluate(() => {
    const root = document.documentElement;
    const vw = root.clientWidth;
    const hidden = (e) => {
      // Content clipped or scrolled inside its own container does not widen the page.
      for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if (o !== "visible" && p.getBoundingClientRect().right <= vw + 1) return true;
      }
      return false;
    };
    const offenders = [...document.querySelectorAll("body *")]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.right > vw + 1 && !hidden(e);
      })
      .map((e) => {
        const cls = typeof e.className === "string" && e.className ? "." + e.className.trim().replace(/\s+/g, ".") : "";
        return `${e.tagName.toLowerCase()}${cls} right=${Math.round(e.getBoundingClientRect().right)}`;
      });
    return {
      scrollWidth: root.scrollWidth,
      clientWidth: vw,
      overflow: root.scrollWidth > vw,
      offenders: offenders.slice(0, 15),
    };
  });
}

/** Scroll the page (and any scrolling ancestor of the header) to its end; is the patient still named on screen? */
async function contextCheck() {
  const scroll = (toEnd) =>
    page.evaluate((end) => {
      const header = document.querySelector('header[aria-label="Patient context"]');
      const boxes = [document.scrollingElement || document.documentElement];
      for (let p = header?.parentElement; p; p = p.parentElement)
        if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) boxes.push(p);
      for (const b of boxes) b.scrollTop = end ? b.scrollHeight : 0;
      window.scrollTo(0, end ? document.documentElement.scrollHeight : 0);
      return document.documentElement.scrollHeight;
    }, toEnd);
  const pageHeight = await scroll(true);
  await page.waitForTimeout(250);
  const seen = await page.evaluate(() => {
    const header = document.querySelector('header[aria-label="Patient context"]');
    if (!header) return { present: false };
    const r = header.getBoundingClientRect();
    const h1 = header.querySelector("h1");
    const hr = h1?.getBoundingClientRect();
    const top = hr ? document.elementFromPoint(hr.left + Math.min(hr.width / 2, 40), hr.top + hr.height / 2) : null;
    return {
      present: true,
      name: h1?.textContent || "",
      text: header.textContent.replace(/\s+/g, " ").slice(0, 200),
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      height: Math.round(r.height),
      innerHeight,
      scrollY: Math.round(scrollY),
      inViewport: r.height > 0 && r.top >= -1 && r.bottom <= innerHeight + 1,
      uncovered: !!top && header.contains(top),
    };
  });
  return { ...seen, pageHeight };
}
const scrollTop = () =>
  page.evaluate(() => {
    const header = document.querySelector('header[aria-label="Patient context"]');
    for (let p = header?.parentElement; p; p = p.parentElement) p.scrollTop = 0;
    window.scrollTo(0, 0);
  });

/** Run one step: act, let the screen settle, then check layout and capture evidence. */
async function step(stage, name, opts, act) {
  const index = String(steps.length + 1).padStart(2, "0");
  bucket = { httpErrors: [], consoleErrors: [] };
  const record = {
    stage,
    name,
    ok: false,
    overflow: null,
    contextVisible: null,
    screenshot: `${OUT}/${VIEWPORT}-${index}-${name}.png`,
    httpErrors: bucket.httpErrors,
    consoleErrors: bucket.consoleErrors,
    notes: [],
  };
  steps.push(record);
  const note = (text) => record.notes.push(text);
  let failure = null;
  let focus = null;
  try {
    // A step may hand back the part of the screen its screenshot should show.
    focus = (await act(note, opts)) || null;
    record.ok = true;
  } catch (error) {
    failure = error;
    note(`STEP FAILED: ${String(error.message || error).split("\n").slice(0, 6).join(" | ")}`);
    const alert = await page.locator('[role="alert"]').allTextContents().catch(() => []);
    if (alert.length) note(`alerts on screen: ${alert.join(" || ").slice(0, 400)}`);
  }
  try {
    await settle();
    await scrollTop();
    const flow = await overflowCheck();
    record.overflow = flow.overflow;
    if (flow.overflow)
      note(`LAYOUT: horizontal overflow scrollWidth=${flow.scrollWidth} clientWidth=${flow.clientWidth}; ${flow.offenders.join("; ") || "no offending element located"}`);
    if (opts.patient && !failure) {
      const seen = await contextCheck();
      record.contextVisible = !!(seen.present && seen.inViewport && seen.uncovered && seen.name.includes(patient.name));
      record.contextDetail = seen;
      await page.screenshot({ path: record.screenshot.replace(/\.png$/, "-scrolled.png") }).catch(() => {});
      const scrolledFlow = await overflowCheck();
      if (scrolledFlow.overflow && !flow.overflow) {
        record.overflow = true;
        note(`LAYOUT: horizontal overflow after scrolling; ${scrolledFlow.offenders.join("; ")}`);
      }
      if (!record.contextVisible)
        note(`LAYOUT: patient context lost after scrolling to the bottom: ${JSON.stringify(seen)}`);
      await scrollTop();
      await page.waitForTimeout(150);
    }
    if (focus && !failure)
      await focus.first().evaluate((e) => e.scrollIntoView({ block: "center" })).then(() => page.waitForTimeout(150)).catch(() => {});
    await page.screenshot({ path: record.screenshot });
  } catch (error) {
    note(`evidence capture failed: ${String(error.message).split("\n")[0]}`);
  }
  const flag = record.ok ? (record.overflow || record.contextVisible === false ? "LAYOUT" : "ok") : "FAILED";
  console.log(`[${VIEWPORT}] ${index} ${stage} / ${name}: ${flag}${record.httpErrors.length ? ` http=${JSON.stringify(record.httpErrors)}` : ""}${record.consoleErrors.length ? ` console=${record.consoleErrors.length}` : ""}`);
  for (const n of record.notes) console.log(`      - ${n}`);
  if (failure) await finish(1);
}

async function finish(code) {
  const stages = {};
  for (const s of steps) stages[s.stage] = (stages[s.stage] ?? true) && s.ok;
  const layout = steps.filter((s) => s.overflow || s.contextVisible === false);
  const exit = code || (layout.length ? 2 : 0);
  const summary = {
    viewport: VIEWPORT,
    size: { width: size.width, height: size.height },
    base: BASE,
    patient,
    completed: exit !== 1 && exit !== 3,
    stages,
    layoutFindings: layout.map((s) => ({ step: s.name, overflow: s.overflow, contextVisible: s.contextVisible, notes: s.notes.filter((n) => n.startsWith("LAYOUT")) })),
    httpErrors: steps.flatMap((s) => s.httpErrors.map((e) => `${s.name}: ${e}`)),
    consoleErrors: steps.flatMap((s) => s.consoleErrors.map((e) => `${s.name}: ${e}`)),
    steps,
    exit,
  };
  writeFileSync(`${OUT}/${VIEWPORT}-journey.json`, JSON.stringify(summary, null, 2));
  console.log(
    `SUMMARY ${VIEWPORT} patient="${patient.name}" mrn=${patient.mrn} steps=${steps.filter((s) => s.ok).length}/${steps.length} ` +
      `stages=${Object.entries(stages).map(([k, v]) => `${k}:${v ? "ok" : "FAILED"}`).join(",")} ` +
      `layoutFindings=${layout.length} httpErrors=${summary.httpErrors.length} consoleErrors=${summary.consoleErrors.length} exit=${exit}`,
  );
  await browser.close();
  process.exit(exit);
}

// ---- interaction helpers -------------------------------------------------------------------

const button = (name, scope = page) => scope.getByRole("button", { name, exact: true });
const roleSelect = () => page.getByLabel("Demonstration role");

/** Click something that sends a write, wait for the server's answer and for the workspace to reload. */
async function write(pathPattern, click) {
  const answered = page.waitForResponse(
    (r) => r.request().method() !== "GET" && pathPattern.test(new URL(r.url()).pathname),
    { timeout: 20000 },
  );
  await click();
  const response = await answered;
  if (response.status() >= 400) {
    const body = await response.text().catch(() => "");
    throw new Error(`${response.request().method()} ${new URL(response.url()).pathname} answered ${response.status()}: ${body.slice(0, 300)}`);
  }
  // Controls are disabled while the operation and the reload that follows it are running.
  await roleSelect().and(page.locator(":enabled")).waitFor();
  return response;
}

async function switchRole(role) {
  // Changing role replaces the session; let the current workspace finish loading first.
  await settle();
  await roleSelect().and(page.locator(":enabled")).waitFor();
  const answered = page.waitForResponse((r) => r.request().method() === "POST" && /\/api\/session/.test(r.url()));
  await roleSelect().selectOption(role);
  const response = await answered;
  if (response.status() >= 400) throw new Error(`role switch to ${role} answered ${response.status()}: ${(await response.text().catch(() => "")).slice(0, 200)}`);
  await page.waitForFunction(
    (wanted) => document.querySelector('select[aria-label="Demonstration role"]')?.value === wanted,
    role,
  );
  await roleSelect().and(page.locator(":enabled")).waitFor();
  if (role === "lab_technician") await page.getByRole("heading", { name: "Laboratory worklist" }).waitFor();
  else await page.getByRole("navigation", { name: "Workspace navigation" }).waitFor();
  await settle();
}

const nav = (name) => page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("button", { name: new RegExp(`^${name}`) });
const tab = (name) => page.getByRole("navigation", { name: "Patient sections" }).getByRole("button", { name, exact: true });
const contextHeader = () => page.locator('header[aria-label="Patient context"]');

/** The waiting-list entry of this run's patient, loading further pages of the queue if needed. */
async function queueEntry() {
  await page.getByRole("heading", { name: "Waiting patients" }).waitFor();
  const entry = page.locator("article.queue-item").filter({ hasText: patient.mrn });
  for (let i = 0; i < 20; i++) {
    await settle();
    if (await entry.count()) return entry.first();
    const more = button("Load more waiting patients");
    if (!(await more.count())) break;
    await more.click();
  }
  await entry.first().waitFor({ timeout: 5000 });
  return entry.first();
}

/** Open this run's patient from the clinician's or nurse's own list. */
async function openOwnPatient() {
  await nav("Patients").click();
  const row = page.locator("button.patient-row").filter({ hasText: patient.mrn });
  for (let i = 0; i < 20 && !(await row.count()); i++) {
    await settle();
    if (await row.count()) break;
    const more = button("Load more patients");
    if (!(await more.count())) break;
    await more.click();
  }
  await row.first().click();
  await contextHeader().getByRole("heading", { name: patient.name }).waitFor();
  await page.getByRole("navigation", { name: "Patient sections" }).waitFor();
}

// ---- journey -------------------------------------------------------------------------------

await step("0-sign-in", "sign-in", {}, async (note) => {
  await page.goto(BASE, { waitUntil: "networkidle" });
  await button("Open demonstration").click();
  await settle();
  const opened = page.getByRole("navigation", { name: "Workspace navigation" });
  const refused = page.locator("main.signin [role=alert]");
  await opened.or(refused).first().waitFor();
  if (!(await opened.count())) {
    const message = (await refused.allTextContents()).join(" ");
    note(`sign-in refused: ${message}`);
    console.error(`SIGN-IN REFUSED: ${message}`);
    await page.screenshot({ path: `${OUT}/${VIEWPORT}-signin-refused.png` }).catch(() => {});
    await finish(3);
  }
  // The 401 on the first session probe happens before anyone is signed in.
  const expected = bucket.httpErrors.filter((e) => /^GET \/api\/session 401/.test(e));
  if (expected.length) {
    note(`ignored ${expected.length} expected "GET /api/session 401" before sign-in`);
    bucket.httpErrors.splice(0, bucket.httpErrors.length, ...bucket.httpErrors.filter((e) => !/^GET \/api\/session 401/.test(e)));
  }
});

// 1. REGISTRATION ---------------------------------------------------------------------------
await step("1-registration", "registrar-registration-form", {}, async () => {
  await switchRole("registrar");
  await button("Register patient").click();
  await page.getByRole("heading", { name: "Register patient", level: 1 }).waitFor();
  await page.getByLabel("Patient name", { exact: true }).fill(patient.name);
  await page.getByLabel("Local MRN", { exact: true }).fill(patient.mrn);
  await page.getByLabel("Date of birth, if known").fill("1990-04-12");
  await page.getByLabel(/^Sex/).selectOption("female");
});

await step("1-registration", "registrar-patient-created", { patient: true }, async (note) => {
  const created = page.waitForResponse((r) => r.request().method() === "POST" && /\/api\/facilityos\/patients$/.test(new URL(r.url()).pathname));
  await button("Check and create local record").click();
  const duplicates = page.getByRole("heading", { name: "Similar records already exist" });
  const header = contextHeader().getByRole("heading", { name: patient.name });
  await duplicates.or(header).first().waitFor();
  if (await duplicates.count()) {
    note("similar records were listed; created a separate record with a stated reason");
    await page.getByLabel("Why is a new record needed?").fill("Synthetic journey run: a different synthetic person.");
    await button("Create a separate record").click();
  }
  const response = await created;
  if (response.status() >= 400) throw new Error(`patient creation answered ${response.status()}: ${(await response.text()).slice(0, 300)}`);
  await header.waitFor();
  await contextHeader().getByText(patient.mrn).waitFor();
});

await step("1-registration", "registrar-visit-registered", { patient: true }, async (note) => {
  const form = page.locator("form").filter({ has: button("Register new visit") });
  const service = form.getByLabel(/^Service/);
  const options = await service.locator("option").evaluateAll((o) => o.map((x) => ({ value: x.value, label: x.textContent })));
  const outpatient = options.find((o) => /outpatient/i.test(o.value + o.label)) || options[0];
  note(`services offered: ${options.map((o) => o.label).join(", ")}; chose ${outpatient.label}`);
  await service.selectOption(outpatient.value);
  await form.getByLabel(/^Arrival/).selectOption("walk_in");
  await form.getByLabel("Reason for visit").fill(`Sore throat (journey ${stamp})`);
  await write(/\/api\/facilityos\/visits$/, () => button("Register new visit", form).click());
  await page.getByRole("heading", { name: "Current visit" }).waitFor();
  await page.getByText(/Visit status: registered .* waiting in the queue/).waitFor();
});

// 2. TRIAGE ---------------------------------------------------------------------------------
await step("2-triage", "nurse-queue", {}, async () => {
  await switchRole("nurse");
  await nav("Queue").click();
  const entry = await queueEntry();
  await entry.getByText("Not triaged").waitFor();
  return entry;
});

await step("2-triage", "nurse-triage-form", {}, async () => {
  const entry = await queueEntry();
  await button("Triage", entry).click();
  await entry.getByRole("heading", { name: "Record triage" }).waitFor();
  await entry.getByLabel("Main complaint").fill("Sore throat and painful swallowing");
  await entry.getByLabel("Duration", { exact: true }).fill("2 days");
  await entry.getByLabel("Triage category").selectOption("urgent");
  await entry.getByLabel("Level of consciousness").selectOption("alert");
  await entry.getByLabel("Pain score (0–10), if assessed").fill("3");
  await entry.getByLabel("Reason for category, if helpful").fill("Synthetic journey assessment");
  return entry;
});

await step("2-triage", "nurse-triage-saved", {}, async () => {
  const entry = await queueEntry();
  await write(/\/visits\/[^/]+\/triage$/, () => button("Save triage", entry).click());
  const triaged = page.locator("article.queue-item").filter({ hasText: patient.mrn });
  await triaged.locator(".acuity.urgent").waitFor();
  await triaged.getByRole("button", { name: "Reassess triage" }).waitFor();
  return triaged.first();
});

// Not a journey stage: what the nurse gets when opening the record from the queue.
await step("2-triage", "nurse-open-record-from-queue", {}, async (note, opts) => {
  const entry = await queueEntry();
  await button("Open record", entry).click();
  await settle();
  const shown = (await contextHeader().locator("h1").allTextContents()).join("");
  if (shown.includes(patient.name)) {
    opts.patient = true;
    const sections = await page.getByRole("navigation", { name: "Patient sections" }).count();
    const body = (await page.locator("section.detail").innerText()).replace(/\s+/g, " ");
    note(`nurse sees the chart of ${shown}; section tabs shown: ${sections ? "yes" : "no"}; screen text starts: ${body.slice(0, 220)}`);
  } else {
    const body = (await page.locator("section.detail").first().innerText().catch(() => "")).replace(/\s+/g, " ");
    note(`PRODUCT: "Open record" on ${patient.name} in the nurse's queue did not show that patient. Header shows "${shown || "no patient"}"; screen text starts: ${body.slice(0, 220)}`);
  }
});

// 3. CONSULTATION ---------------------------------------------------------------------------
await step("3-consultation", "clinician-queue", {}, async () => {
  await switchRole("clinician");
  await nav("Queue").click();
  const entry = await queueEntry();
  await button("Take responsibility", entry).waitFor();
  return entry;
});

await step("3-consultation", "clinician-claimed-patient-overview", { patient: true }, async () => {
  const entry = await queueEntry();
  await write(/\/visits\/[^/]+\/claim$/, () => button("Take responsibility", entry).click());
  await contextHeader().getByRole("heading", { name: patient.name }).waitFor();
  await page.getByRole("navigation", { name: "Patient sections" }).waitFor();
  await contextHeader().locator(".acuity.urgent").waitFor();
  await contextHeader().getByText("Allergies:").waitFor();
  await button("New encounter", contextHeader()).and(page.locator(":enabled")).waitFor();
});

await step("3-consultation", "clinician-encounter-started", { patient: true }, async () => {
  await write(/\/visits\/[^/]+\/encounters$/, () => button("New encounter", contextHeader()).click());
  await page.getByRole("heading", { name: "Clinical documentation" }).waitFor();
  await page.getByLabel("Encounter note").waitFor();
});

await step("3-consultation", "clinician-note-draft-saved", { patient: true }, async () => {
  await tab("Documentation").click();
  await page.getByLabel("Encounter note").fill(noteText);
  await write(/\/encounters\/[^/]+\/notes$/, () => button("Save draft").click());
  await page.waitForFunction((text) => document.querySelector("textarea")?.value === text, noteText);
  await button("Review and sign").and(page.locator(":enabled")).waitFor();
});

// 4. SIGNING --------------------------------------------------------------------------------
await step("4-signing", "clinician-signing-review", { patient: true }, async () => {
  await write(/\/notes\/[^/]+\/sign-intents$/, () => button("Review and sign").click());
  const review = page.getByRole("region", { name: "Professional signing review" });
  await review.waitFor();
  await review.locator("pre").filter({ hasText: noteText }).waitFor();
  await review.getByText(`${patient.name} · ${patient.mrn}`).waitFor();
  await review.getByLabel("I have reviewed this exact content and confirm it professionally.").check();
  await button("Confirm and sign", review).and(page.locator(":enabled")).waitFor();
  return review;
});

await step("4-signing", "clinician-note-signed", { patient: true }, async () => {
  await write(/\/sign-intents\/[^/]+\/finalize$/, () => button("Confirm and sign").click());
  const signed = page.locator("article.signed-note").filter({ hasText: noteText });
  await signed.getByRole("heading", { name: "Signed note" }).waitFor();
  await signed.getByText("Institutional attestation").waitFor();
  await page.getByRole("region", { name: "Professional signing review" }).waitFor({ state: "detached" });
});

// 5. LABORATORY RESULTS ---------------------------------------------------------------------
const order = () => page.locator("article.task-item").filter({ hasText: testName });
let collectedBy = "";

await step("5-laboratory", "clinician-order-form", { patient: true }, async (note) => {
  await tab("Orders and results").click();
  const form = page.locator("form").filter({ has: button("Place order") });
  await form.getByLabel("Test", { exact: true }).fill(testName);
  await form.getByLabel("Specimen", { exact: true }).fill("Venous blood");
  await form.getByLabel("Priority").selectOption("urgent");
  const service = form.getByLabel("Laboratory service");
  const options = await service.locator("option").evaluateAll((o) => o.map((x) => ({ value: x.value, label: x.textContent })));
  const lab = options.find((o) => /lab/i.test(o.value + o.label));
  note(`performing services offered: ${options.slice(1).map((o) => o.label).join(", ")}; chose ${lab?.label}`);
  if (!lab) throw new Error("no laboratory service is offered in the order form");
  await service.selectOption(lab.value);
  await form.getByLabel("Clinical note for the laboratory, if any").fill("Synthetic journey order");
});

await step("5-laboratory", "clinician-order-placed", { patient: true }, async () => {
  await write(/\/visits\/[^/]+\/orders$/, () => button("Place order").click());
  await order().getByRole("heading", { name: `${testName} · Awaiting specimen` }).waitFor();
});

await step("5-laboratory", "specimen-collected", { patient: true }, async (note) => {
  // Whoever the workspace lets collect: the clinician here, otherwise the nurse on the same chart.
  if (!(await button("Collect specimen", order()).count())) {
    note("the clinician is not offered specimen collection; switching to the nurse");
    await switchRole("nurse");
    await openOwnPatient();
    await tab("Orders and results").click();
    collectedBy = "nurse";
  } else collectedBy = "clinician";
  await button("Collect specimen", order()).click();
  await order().getByLabel("Patient name as confirmed").fill(patient.name);
  await order().getByLabel("MRN as confirmed").fill(patient.mrn);
  await write(/\/orders\/[^/]+\/specimens$/, () => button("Record specimen collected", order()).click());
  await order().getByRole("heading", { name: `${testName} · Specimen collected, not yet at the laboratory` }).waitFor();
  await order().getByText(/Specimen \S+ · collected/).waitFor();
  note(`specimen collected by the ${collectedBy}`);
});

await step("5-laboratory", "lab-worklist", {}, async () => {
  await switchRole("lab_technician");
  const more = button("Load more orders");
  for (let i = 0; i < 20 && !(await order().count()) && (await more.count()); i++) {
    await more.click();
    await settle();
  }
  await order().first().waitFor();
  await order().getByText(`${patient.name} · ${patient.mrn}`).waitFor();
  return order();
});

await step("5-laboratory", "lab-specimen-received", {}, async (note) => {
  const label = await order().getByText(/Specimen \S+ · collected/).first().textContent();
  const accession = label.match(/Specimen (\S+) ·/)[1];
  note(`accession typed from the specimen line: ${accession}`);
  await order().getByLabel("Accession number on the specimen label").fill(accession);
  await write(/\/specimens\/[^/]+\/receive$/, () => button("Receive specimen", order()).click());
  await order().getByRole("heading", { name: "Enter values" }).waitFor();
  return order();
});

await step("5-laboratory", "lab-values-entered", {}, async () => {
  const item = order();
  await item.getByLabel("Test", { exact: true }).fill("Haemoglobin");
  await item.getByLabel("Value", { exact: true }).fill("13.2");
  await item.getByLabel("Unit", { exact: true }).fill("g/dL");
  await item.getByLabel("Reference range").fill("12.0-15.5");
  await item.getByLabel("Your assessment").selectOption("normal");
  await item.getByLabel("Laboratory comment, if any").fill("Synthetic journey result");
  await write(/\/orders\/[^/]+\/reports$/, () => button("Save values for verification", item).click());
  await order().getByRole("heading", { name: "Entered values awaiting verification" }).waitFor();
  return order();
});

await step("5-laboratory", "lab-result-verified", {}, async (note) => {
  await button("Verify and release report", order()).scrollIntoViewIfNeeded();
  await write(/\/laboratory\/reports\/[^/]+\/verify$/, () => button("Verify and release report", order()).click());
  await order().first().waitFor({ state: "detached" });
  await page.getByRole("navigation", { name: "Laboratory views" }).getByRole("button", { name: "Reported" }).click();
  await page.getByRole("heading", { name: "Reported results" }).waitFor();
  await order().getByRole("heading", { name: "Final report" }).waitFor();
  await order().getByText("Haemoglobin").waitFor();
  const by = await order().locator("small").filter({ hasText: "Verified by" }).textContent();
  note(`reported view shows: ${by.trim()}`);
  return order();
});

await step("5-laboratory", "clinician-my-work-result-awaiting", {}, async () => {
  await switchRole("clinician");
  await nav("My work").waitFor();
  await nav("My work").filter({ hasText: /results\)/ }).waitFor();
  await nav("My work").click();
  const awaiting = page.getByRole("region", { name: "Results to review" }).locator("article").filter({ hasText: patient.mrn });
  await awaiting.getByRole("heading", { name: testName }).waitFor();
  await awaiting.getByText("not yet acknowledged").waitFor();
  return awaiting;
});

await step("5-laboratory", "clinician-result-opened", { patient: true }, async (note) => {
  const awaiting = page.getByRole("region", { name: "Results to review" }).locator("article").filter({ hasText: patient.mrn });
  await button("Open orders and results", awaiting).click();
  await contextHeader().getByRole("heading", { name: patient.name }).waitFor();
  await page.getByRole("navigation", { name: "Patient sections" }).waitFor();
  await settle();
  const active = (await page.getByRole("navigation", { name: "Patient sections" }).locator("button.active").textContent()).trim();
  if (active !== "Orders and results") {
    note(`PRODUCT: "Open orders and results" opened the patient on the "${active}" tab, not on Orders and results`);
    await tab("Orders and results").click();
  }
  await order().getByRole("heading", { name: `${testName} · Reported` }).waitFor();
  await order().getByRole("heading", { name: "Final report" }).waitFor();
  await order().getByRole("heading", { name: "awaiting your acknowledgement" }).waitFor();
  await order().getByRole("cell", { name: "Haemoglobin" }).waitFor();
});

await step("5-laboratory", "clinician-result-acknowledged", { patient: true }, async () => {
  await write(/\/result-reviews\/[^/]+\/acknowledge$/, () => button("Acknowledge result", order()).click());
  await order().getByRole("heading", { name: "acknowledged, awaiting your decision" }).waitFor();
  await button("Acknowledge result", order()).waitFor({ state: "detached" });
});

await step("5-laboratory", "clinician-result-review-closed", { patient: true }, async () => {
  await order().getByLabel("Decision").selectOption("no_action");
  await order().getByLabel("Why no action is needed").fill("Within range; synthetic journey.");
  await write(/\/result-reviews\/[^/]+\/resolve$/, () => button("Close result review", order()).click());
  await button("Close result review", order()).waitFor({ state: "detached" });
  await order().getByRole("heading", { name: "Final report" }).waitFor();
});

// 6. PRESCRIBING ----------------------------------------------------------------------------
await step("6-prescribing", "clinician-prescription-draft", { patient: true }, async () => {
  await tab("Prescriptions").click();
  await button("New prescription").click();
  const form = page.locator("form").filter({ has: button("Save and review before issuing") });
  const values = {
    Medicine: medicine,
    Form: "tablet",
    Strength: "500 mg",
    Dose: "1 tablet",
    Route: "oral",
    Frequency: "three times daily",
    Duration: "5 days",
    "Quantity to supply": "15 tablets",
    Indication: "sore throat",
    "Instructions for the patient, if any": "Take with water after food.",
  };
  for (const [label, value] of Object.entries(values)) await form.getByLabel(label, { exact: true }).fill(value);
  const until = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
  await form.getByLabel("Valid until").fill(until);
  await form.getByLabel("Repeats allowed").fill("0");
  await form.getByLabel("Note to the pharmacy, if any").fill("Synthetic journey prescription");
});

await step("6-prescribing", "clinician-prescription-review", { patient: true }, async () => {
  const frozen = page.waitForResponse((r) => r.request().method() === "POST" && /\/prescriptions\/[^/]+\/issue-intents$/.test(new URL(r.url()).pathname));
  await write(/\/visits\/[^/]+\/prescriptions$/, () => button("Save and review before issuing").click());
  const response = await frozen;
  if (response.status() >= 400) throw new Error(`issue-intents answered ${response.status()}: ${(await response.text()).slice(0, 300)}`);
  const review = page.locator("form.review-panel");
  await review.getByRole("heading", { name: "Review before issuing" }).waitFor();
  await review.getByText(medicine).first().waitFor();
  await review.getByRole("region", { name: "Safety information" }).waitFor();
  await review.getByLabel(/I have read the recorded allergies and medicines/).check();
  await review.getByLabel("I confirm this prescription as the responsible clinician.").check();
  await button("Issue prescription", review).and(page.locator(":enabled")).waitFor();
  return review;
});

await step("6-prescribing", "clinician-prescription-issued", { patient: true }, async () => {
  await write(/\/prescription-intents\/[^/]+\/issue$/, () => button("Issue prescription").click());
  const issued = page.locator("article.signed-note").filter({ hasText: medicine });
  await issued.getByRole("heading", { name: /^Prescription · / }).waitFor();
  await issued.getByText(`${patient.name} · ${patient.mrn}`).waitFor();
  await issued.getByText(/Issued by .*Institutional attestation/).waitFor();
  await page.locator("form.review-panel").waitFor({ state: "detached" });
});

await finish(0);
