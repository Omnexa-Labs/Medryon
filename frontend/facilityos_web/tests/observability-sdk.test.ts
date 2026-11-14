// @vitest-environment jsdom
/**
 * End-to-end privacy checks of this portal's observability glue against the
 * REAL SDKs (posthog-js, @sentry/browser): only the network is stubbed. The
 * assertions run on the serialized payloads that would leave the browser.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OBSERVABILITY_META_NAME } from "@facilityos/portal-server/observability";

const PATIENT = "3f2a9c1e-1111-4222-8333-444455556666";
const OTHER_PATIENT = "9b8c7d6e-5555-4666-8777-888899990000";
const PHONE = "0241234567";
const PAGE = `/patients/${PATIENT}/notes?phone=${PHONE}&utm_source=x&gclid=abc123`;
const REFERRER = `https://mail.example.org/inbox/${PATIENT}?patient=Ama+Mensah`;
const POSTHOG_HOST = "https://posthog.test.medapp.example";
const SENTRY_DSN =
  "https://0123456789abcdef0123456789abcdef@sentry.test.medapp.example/4";
/** Values that must never appear in anything sent. */
const LEAKS = [
  PATIENT,
  OTHER_PATIENT,
  PHONE,
  "phone=",
  "utm_",
  "gclid",
  "abc123",
  "mail.example.org",
  "Ama",
  "Mensah",
  "HIV",
  "dialysis",
  "penicillin",
  "eyJhbGciOi",
  "access_token",
  "nurse@ward.example",
];

function setMeta(settings: Record<string, unknown> | null) {
  document.head
    .querySelectorAll(`meta[name="${OBSERVABILITY_META_NAME}"]`)
    .forEach((node) => node.remove());
  if (!settings) return;
  const meta = document.createElement("meta");
  meta.name = OBSERVABILITY_META_NAME;
  meta.content = JSON.stringify(settings);
  document.head.append(meta);
}

function expectNoLeaks(text: string) {
  for (const leak of LEAKS) expect(text, `leaked ${leak}`).not.toContain(leak);
}

interface Sent {
  url: string;
  body: string;
}

/**
 * Records every request posthog-js makes over fetch, XHR or beacon. Installed
 * once, before posthog-js is imported: the SDK keeps references to these
 * globals from module load (node_modules are not re-evaluated per test).
 */
const sent: Sent[] = [];
const bodyText = (body: unknown) =>
  typeof body === "string" ? body : body == null ? "" : String(body);
vi.stubGlobal(
  "fetch",
  vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({ url: String(input), body: bodyText(init?.body) });
    return new Response("{}", { status: 200 });
  }),
);
class FakeXhr {
  status = 200;
  readyState = 4;
  responseText = "{}";
  withCredentials = false;
  onreadystatechange: (() => void) | null = null;
  private target = "";
  open(_method: string, url: string) {
    this.target = url;
  }
  setRequestHeader() {}
  send(body?: unknown) {
    sent.push({ url: this.target, body: bodyText(body) });
    this.onreadystatechange?.();
  }
}
vi.stubGlobal("XMLHttpRequest", FakeXhr);
Object.defineProperty(navigator, "sendBeacon", {
  configurable: true,
  value: (url: string, body: unknown) => {
    sent.push({ url, body: bodyText(body) });
    return true;
  },
});

/** Decodes posthog-js request bodies (`data=<base64>` or JSON) into events. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function events(): Array<Record<string, any>> {
  return sent.flatMap(({ body }) => {
    if (!body) return [];
    let json = body;
    if (body.startsWith("data=")) {
      const encoded = decodeURIComponent(body.slice(5));
      json = Buffer.from(encoded, "base64").toString("utf8");
    }
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : parsed.batch ?? [parsed];
  });
}

describe("PostHog through the portal glue (real posthog-js)", () => {
  beforeEach(() => {
    vi.resetModules();
    window.history.replaceState({}, "", PAGE);
    Object.defineProperty(document, "referrer", {
      configurable: true,
      value: REFERRER,
    });
    localStorage.clear();
    sessionStorage.clear();
    sent.length = 0;
  });
  afterEach(() => {
    vi.restoreAllMocks();
    setMeta(null);
  });

  async function loadGlue() {
    const posthog = (await import("posthog-js")).default;
    const init = posthog.init.bind(posthog);
    // Test-only: send each event immediately and uncompressed so the stubbed
    // network sees readable payloads. Every other option is the portal's.
    const spy = vi
      .spyOn(posthog, "init")
      .mockImplementation((token, config) =>
        init(token, { ...config, request_batching: false, disable_compression: true }),
      );
    const { analytics } = await import("@/lib/observability/analytics");
    return { posthog, analytics, init: spy };
  }

  it("stays off, and sends nothing, until settings name a key and our host", async () => {
    setMeta({ posthogKey: "phc_testProjectKey123" }); // no host: off
    const { analytics, init } = await loadGlue();
    analytics.pageview();
    analytics.reset();
    expect(analytics.start()).toBe(false);
    expect(init).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it("sends only sanitized pageviews and isolates successive accounts", async () => {
    const scriptsBefore = document.scripts.length;
    setMeta({
      posthogKey: "phc_testProjectKey123",
      posthogHost: POSTHOG_HOST,
      appEnv: "test",
    });
    const { posthog, analytics, init } = await loadGlue();

    analytics.sessionChanged("scope-nurse-a"); // signed-in session hydrated
    analytics.pageview();
    expect(init).toHaveBeenCalledTimes(1);
    expect(init.mock.calls[0][1]).toMatchObject({
      api_host: POSTHOG_HOST,
      persistence: "memory",
      autocapture: false,
      advanced_disable_flags: true,
      disable_external_dependency_loading: true,
    });

    // Account A browses to a second record, then signs out.
    window.history.pushState({}, "", `/patients/${OTHER_PATIENT}?phone=${PHONE}`);
    analytics.pageview();
    analytics.reset();
    analytics.sessionChanged(null);

    // Account B signs in on the same browser tab.
    analytics.sessionChanged("scope-nurse-b");
    window.history.pushState({}, "", `/patients/${PATIENT}/notes?utm_source=x`);
    analytics.pageview();
    posthog.capture("$autocapture", { $el_text: "Ama Mensah" }); // not allowlisted

    const captured = events();
    expectNoLeaks(JSON.stringify(sent));
    // Every request went to our host only, to the capture endpoint only: no
    // /flags, /decide, remote config, surveys or external scripts.
    expect(sent.length).toBeGreaterThan(0);
    for (const { url } of sent) {
      expect(new URL(url).origin).toBe(POSTHOG_HOST);
      expect(new URL(url).pathname).toMatch(/^\/(e|i\/v0\/e|batch)\/?$/);
    }
    expect(document.scripts.length).toBe(scriptsBefore);
    // Nothing persisted to the browser.
    expect(document.cookie).toBe("");
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);

    // First event is the sanitized pageview; only pageviews leave the page.
    expect(captured.map((e) => e.event)).toEqual([
      "$pageview",
      "$pageview",
      "$pageview",
    ]);
    const [first, second, third] = captured;
    expect(first.properties.$current_url).toBe("http://localhost:3000/patients/:id/notes");
    expect(second.properties.$current_url).toBe("http://localhost:3000/patients/:id");
    expect(first.properties.app_env).toBe("test");
    for (const event of captured) {
      const props = { ...event.properties, ...event.$set, ...event.$set_once };
      for (const key of Object.keys(props)) {
        expect(key).not.toMatch(/referr|utm_|clid|campaign|title|search/);
        if (/url$|pathname$/.test(key) && typeof props[key] === "string")
          expect(props[key]).not.toMatch(/\?|#/);
      }
    }
    expect(captured.some((e) => "$session_entry_url" in e.properties)).toBe(true);

    // Same person within a session; a different person after the reset.
    expect(second.properties.distinct_id).toBe(first.properties.distinct_id);
    expect(second.properties.$session_id).toBe(first.properties.$session_id);
    expect(third.properties.distinct_id).not.toBe(first.properties.distinct_id);
    expect(third.properties.$session_id).not.toBe(first.properties.$session_id);
    expect(third.properties.$device_id).not.toBe(first.properties.$device_id);
  });
});

describe("Sentry with the portal's browser options (real @sentry/browser)", () => {
  afterEach(async () => {
    const Sentry = await import("@sentry/browser");
    await Sentry.close(0);
    vi.restoreAllMocks();
    setMeta(null);
  });

  it("is off without a self-hosted DSN", async () => {
    setMeta({ sentryDsn: "https://0123456789abcdef@o1.ingest.sentry.io/4" });
    const { sentryBrowserOptions } = await import("@/lib/observability/browser");
    expect(sentryBrowserOptions()).toBeNull();
  });

  it("sends exception types and frames, never values, messages, user or extras", async () => {
    window.history.replaceState({}, "", PAGE);
    setMeta({ sentryDsn: SENTRY_DSN, release: "test123", appEnv: "test" });
    const Sentry = await import("@sentry/browser");
    const { serializeEnvelope } = await import("@sentry/core");
    const { sentryBrowserOptions } = await import("@/lib/observability/browser");
    const options = sentryBrowserOptions();
    expect(options).not.toBeNull();

    const envelopes: string[] = [];
    Sentry.init({
      ...options!,
      transport: () => ({
        send: async (envelope) => {
          const raw = serializeEnvelope(envelope);
          envelopes.push(typeof raw === "string" ? raw : new TextDecoder().decode(raw));
          return { statusCode: 200 };
        },
        flush: async () => true,
      }),
    });

    Sentry.setUser({ id: "user-42", email: "nurse@ward.example", ip_address: "10.0.0.1" });
    Sentry.setExtra("access_token", "eyJhbGciOiJIUzI1NiJ9.secret");
    Sentry.setTag("patient", "Ama Mensah");
    Sentry.setContext("patient", { name: "Ama Mensah", diagnosis: "HIV" });
    Sentry.addBreadcrumb({ category: "console", level: "log", message: "Ama Mensah HIV" });
    Sentry.addBreadcrumb({ category: "ui.click", message: "button#patient-Ama-Mensah" });
    Sentry.addBreadcrumb({
      type: "http",
      category: "fetch",
      data: {
        method: "GET",
        url: `https://pms.test/api/pms/patients/${PATIENT}?phone=${PHONE}`,
        status_code: 500,
        request_body: "Ama Mensah",
      },
    });
    Sentry.addBreadcrumb({
      category: "navigation",
      data: { from: PAGE, to: `/patients/${OTHER_PATIENT}` },
    });
    Sentry.captureException(
      new Error("Patient Ama Mensah 0241234567 diagnosed with HIV; allergic to penicillin"),
    );
    Sentry.captureMessage("Ama Mensah missed dialysis");
    await Sentry.flush(2000);

    const all = envelopes.join("\n");
    expect(envelopes.length).toBeGreaterThanOrEqual(2);
    expectNoLeaks(all);
    expect(all).not.toContain("user-42");
    expect(all).not.toContain("10.0.0.1");

    const items = envelopes.flatMap((envelope) =>
      envelope
        .split("\n")
        .slice(1)
        .filter((line) => line.startsWith("{"))
        .map((line) => JSON.parse(line)),
    );
    const error = items.find((item) => item.exception);
    expect(error).toBeDefined();
    expect(error.exception.values[0]).toMatchObject({ type: "Error", value: "[filtered]" });
    const frame = error.exception.values[0].stacktrace.frames.at(-1);
    expect(Object.keys(frame).sort()).toEqual(
      expect.arrayContaining(["filename", "lineno"]),
    );
    for (const f of error.exception.values[0].stacktrace.frames)
      expect(Object.keys(f).every((k) => ["filename", "module", "function", "lineno", "colno", "in_app"].includes(k))).toBe(true);
    expect(error.release).toBe("test123");
    expect(error.environment).toBe("test");
    expect(error.user).toBeUndefined();
    expect(error.extra).toBeUndefined();
    expect(error.request).toEqual({ url: "/patients/:id/notes" });
    expect(error.tags?.patient).toBeUndefined();
    expect(error.contexts?.patient).toBeUndefined();
    expect(error.breadcrumbs.map((b: { category: string }) => b.category)).toEqual(
      expect.not.arrayContaining(["console", "ui.click"]),
    );
    expect(error.breadcrumbs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          category: "fetch",
          data: { method: "GET", status_code: 500, url: "https://pms.test/api/pms/patients/:id" },
        }),
        expect.objectContaining({
          category: "navigation",
          data: { from: "/patients/:id/notes", to: "/patients/:id" },
        }),
      ]),
    );
    const message = items.find((item) => item.message);
    expect(message.message).toBe("[filtered]");
    // No release-health session (it would carry the user id as `did`).
    expect(all).not.toMatch(/"type":"session"/);
  });
});
