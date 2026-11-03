import { describe, expect, it, vi } from "vitest";
import {
  MAX_BREADCRUMBS,
  OBSERVABILITY_META_NAME,
  SENTRY_DATA_COLLECTION,
  browserSentryOptions,
  filterPostHogEvent,
  filterSentryBreadcrumb,
  filterSentryEvent,
  filterSentryTransaction,
  observabilityCsp,
  parsePostHogHost,
  parsePublicSettings,
  parseSampleRate,
  parseSentryDsn,
  posthogOptions,
  publicObservabilitySettings,
  createPageviewAnalytics,
  readPublicSettings,
  sanitizePath,
  sanitizeTransactionName,
  sanitizeUrl,
  sentryBuildSettings,
  sentryUploadOptions,
  serializePublicSettings,
  serverSentryOptions,
  serverSentrySettings,
  whenPublicSettingsReady,
  withoutBlockedIntegrations,
} from "../src/observability.js";

const DSN = "https://0123456789abcdef0123456789abcdef@sentry.test.medapp.example/4";
const HOST = "https://posthog.test.medapp.example";
const KEY = "phc_testProjectKey123";
const UUID = "3f2a9c1e-1111-2222-3333-444455556666";
const PROD = { NODE_ENV: "production" };

/** Every string anywhere in a value, for "nothing leaks" assertions. */
function serialized(value: unknown): string {
  return JSON.stringify(value);
}

describe("settings", () => {
  it("is off by default and never falls back to a SaaS host", () => {
    const settings = publicObservabilitySettings(PROD);
    expect(settings).toEqual({ tracesSampleRate: 0 });
    expect(observabilityCsp(PROD).connectSrc).toEqual([]);
    expect(browserSentryOptions(settings)).toBeNull();
    expect(posthogOptions(settings)).toBeNull();
    expect(serverSentryOptions(PROD)).toBeNull();
  });

  it("reads the runtime PUBLIC_* names and SENTRY_RELEASE", () => {
    const settings = publicObservabilitySettings({
      ...PROD,
      PUBLIC_SENTRY_DSN: DSN,
      PUBLIC_POSTHOG_HOST: `${HOST}/`,
      PUBLIC_POSTHOG_KEY: KEY,
      PUBLIC_APP_ENV: "test",
      PUBLIC_SENTRY_TRACES_SAMPLE_RATE: "0.05",
      SENTRY_RELEASE: "0123abcd",
    });
    expect(settings).toEqual({
      appEnv: "test",
      release: "0123abcd",
      sentryDsn: DSN,
      tracesSampleRate: 0.05,
      posthogKey: KEY,
      posthogHost: HOST,
    });
    expect(observabilityCsp(settings).connectSrc).toEqual([
      "https://sentry.test.medapp.example",
      HOST,
    ]);
  });

  it("ignores build-time NEXT_PUBLIC_* names", () => {
    expect(
      publicObservabilitySettings({
        ...PROD,
        NEXT_PUBLIC_SENTRY_DSN: DSN,
        NEXT_PUBLIC_POSTHOG_HOST: HOST,
        NEXT_PUBLIC_POSTHOG_KEY: KEY,
      }),
    ).toEqual({ tracesSampleRate: 0 });
  });

  it.each([
    ["sentry.io", "https://0123456789abcdef@o1.ingest.sentry.io/4"],
    ["sentry.io apex", "https://0123456789abcdef@sentry.io/4"],
    ["de.sentry.io", "https://0123456789abcdef@o1.ingest.de.sentry.io/4"],
    ["plain http", "http://0123456789abcdef@sentry.test.medapp.example/4"],
    ["secret key", "https://0123456789abcdef:secret@sentry.test.medapp.example/4"],
    ["query", `${DSN}?x=1`],
    ["no project", "https://0123456789abcdef@sentry.test.medapp.example/"],
    ["no key", "https://sentry.test.medapp.example/4"],
    ["garbage", "not a url"],
  ])("refuses a %s DSN", (_name, dsn) => {
    expect(parseSentryDsn(dsn)).toBeUndefined();
    expect(publicObservabilitySettings({ ...PROD, PUBLIC_SENTRY_DSN: dsn }).sentryDsn).toBeUndefined();
  });

  it.each([
    "https://posthog.com",
    "https://app.posthog.com",
    "http://posthog.test.medapp.example",
    `${HOST}/ingest`,
    `${HOST}/?token=1`,
    "https://user@posthog.test.medapp.example",
  ])("refuses PostHog host %s and leaves PostHog off", (host) => {
    expect(parsePostHogHost(host)).toBeUndefined();
    const settings = publicObservabilitySettings({
      ...PROD,
      PUBLIC_POSTHOG_HOST: host,
      PUBLIC_POSTHOG_KEY: KEY,
    });
    expect(settings.posthogKey).toBeUndefined();
    expect(observabilityCsp(settings).connectSrc).toEqual([]);
  });

  it.each(["us", "eu"])("accepts %s Cloud ingestion and its regional asset origin", (region) => {
    const host = `https://${region}.i.posthog.com`;
    const settings = publicObservabilitySettings({ ...PROD, PUBLIC_POSTHOG_HOST: host, PUBLIC_POSTHOG_KEY: KEY });
    expect(settings.posthogHost).toBe(host);
    expect(observabilityCsp(settings).connectSrc).toEqual([host, `https://${region}-assets.i.posthog.com`]);
  });

  it("needs both the PostHog key and host; refuses personal API keys", () => {
    expect(publicObservabilitySettings({ ...PROD, PUBLIC_POSTHOG_KEY: KEY }).posthogKey).toBeUndefined();
    expect(publicObservabilitySettings({ ...PROD, PUBLIC_POSTHOG_HOST: HOST }).posthogHost).toBeUndefined();
    expect(
      publicObservabilitySettings({
        ...PROD,
        PUBLIC_POSTHOG_HOST: HOST,
        PUBLIC_POSTHOG_KEY: "phx_personalSecretKey1",
      }).posthogKey,
    ).toBeUndefined();
  });

  it("accepts http://localhost only outside production", () => {
    const local = "http://0123456789abcdef@localhost:9000/1";
    expect(publicObservabilitySettings({ ...PROD, PUBLIC_SENTRY_DSN: local }).sentryDsn).toBeUndefined();
    expect(publicObservabilitySettings({ NODE_ENV: "development", PUBLIC_SENTRY_DSN: local }).sentryDsn).toBe(local);
    expect(
      publicObservabilitySettings({ NODE_ENV: "development", PUBLIC_SENTRY_DSN: "http://0123456789abcdef@sentry.lan/1" }).sentryDsn,
    ).toBeUndefined();
    expect(parsePostHogHost("http://localhost:8000", { allowLocalHttp: true })).toBe("http://localhost:8000");
    expect(parsePostHogHost("http://localhost:8000")).toBeUndefined();
  });

  it("clamps the traces sample rate to [0, 0.2]", () => {
    expect(parseSampleRate(undefined)).toBe(0);
    expect(parseSampleRate("nope")).toBe(0);
    expect(parseSampleRate("-1")).toBe(0);
    expect(parseSampleRate("0.1")).toBe(0.1);
    expect(parseSampleRate("1")).toBe(0.2);
    expect(parseSampleRate(Infinity)).toBe(0);
  });

  it("drops malformed environment and release names", () => {
    const settings = publicObservabilitySettings({
      ...PROD,
      PUBLIC_APP_ENV: "test env<script>",
      SENTRY_RELEASE: "a/b c",
    });
    expect(settings.appEnv).toBeUndefined();
    expect(settings.release).toBeUndefined();
  });

  it("server Sentry: SENTRY_DSN → PUBLIC_SENTRY_DSN, SENTRY_ENVIRONMENT → PUBLIC_APP_ENV", () => {
    const serverDsn = "https://fedcba9876543210@sentry.test.medapp.example/7";
    expect(
      serverSentrySettings({
        ...PROD,
        SENTRY_DSN: serverDsn,
        PUBLIC_SENTRY_DSN: DSN,
        SENTRY_ENVIRONMENT: "staging",
        PUBLIC_APP_ENV: "test",
        SENTRY_RELEASE: "abc123",
      }),
    ).toEqual({ dsn: serverDsn, environment: "staging", release: "abc123", tracesSampleRate: 0 });
    expect(serverSentrySettings({ ...PROD, PUBLIC_SENTRY_DSN: DSN, PUBLIC_APP_ENV: "test" })).toMatchObject({
      dsn: DSN,
      environment: "test",
    });
    // A refused server DSN falls back instead of sending to SaaS.
    expect(
      serverSentrySettings({ ...PROD, SENTRY_DSN: "https://0123456789abcdef@o1.ingest.sentry.io/1", PUBLIC_SENTRY_DSN: DSN }).dsn,
    ).toBe(DSN);
    expect(serverSentrySettings({ ...PROD, SENTRY_DSN: "http://0123456789abcdef@10.0.0.4/1" }).dsn).toBeUndefined();
  });
});

describe("meta tag round trip", () => {
  it("serializes only public values and re-validates on parse", () => {
    const settings = publicObservabilitySettings({
      ...PROD,
      PUBLIC_SENTRY_DSN: DSN,
      PUBLIC_POSTHOG_HOST: HOST,
      PUBLIC_POSTHOG_KEY: KEY,
      PUBLIC_APP_ENV: "test",
      SENTRY_AUTH_TOKEN: "sntrys_secret",
      SENTRY_DSN: "https://fedcba9876543210@sentry.test.medapp.example/7",
    });
    const json = serializePublicSettings(settings);
    expect(json).not.toContain("sntrys_secret");
    expect(json).not.toContain("fedcba9876543210");
    expect(parsePublicSettings(json)).toEqual(settings);
  });

  it("rejects tampered Sentry SaaS settings while preserving valid PostHog Cloud settings", () => {
    expect(
      parsePublicSettings(
        JSON.stringify({ sentryDsn: "https://0123456789abcdef@o1.ingest.sentry.io/4", posthogKey: KEY, posthogHost: "https://eu.i.posthog.com" }),
      ),
    ).toEqual({ tracesSampleRate: 0, posthogKey: KEY, posthogHost: "https://eu.i.posthog.com" });
    expect(parsePublicSettings("{not json")).toEqual({ tracesSampleRate: 0 });
    expect(parsePublicSettings(null)).toEqual({ tracesSampleRate: 0 });
    expect(parsePublicSettings(JSON.stringify({ tracesSampleRate: 5 }))).toEqual({ tracesSampleRate: 0.2 });
  });

  it("reads the meta tag from a document", () => {
    const content = serializePublicSettings(publicObservabilitySettings({ ...PROD, PUBLIC_SENTRY_DSN: DSN }));
    const doc = {
      querySelector: (selector: string) =>
        selector === `meta[name="${OBSERVABILITY_META_NAME}"]` ? { getAttribute: () => content } : null,
    };
    expect(readPublicSettings(doc).sentryDsn).toBe(DSN);
    expect(readPublicSettings(null)).toEqual({ tracesSampleRate: 0 });
  });
});

describe("sanitizePath / sanitizeUrl", () => {
  it.each([
    [`/patients/${UUID}/notes?phone=0241234567&token=abc#frag`, "/patients/:id/notes"],
    ["/visits/42", "/visits/:id"],
    ["/staff/ama.mensah@clinic.example/edit", "/staff/:id/edit"],
    ["/invite/eyJhbGciOiJIUzI1NiJ9abcdefghijklmnopqrstuvwxyz", "/invite/:id"],
    ["/handoff/Xk2pQ9", "/handoff/Xk2pQ9"],
    ["/handoff/Xk29Q9a8", "/handoff/:id"],
    ["/patients/[id]/notes", "/patients/[id]/notes"],
    ["/inventory/stock", "/inventory/stock"],
    ["/search/ama%20mensah", "/search/:id"],
    ["/", "/"],
    ["/_next/static/chunks/main-app.js", "/_next/static/chunks/main-app.js"],
  ])("sanitizePath(%s) = %s", (input, expected) => {
    expect(sanitizePath(input)).toBe(expected);
  });

  it("keeps scheme and host, drops credentials, query and fragment", () => {
    expect(sanitizeUrl(`https://user:pw@pms.test/patients/${UUID}?q=1#x`)).toBe("https://pms.test/patients/:id");
    expect(sanitizePath(`https://pms.test/patients/${UUID}?q=1`)).toBe("/patients/:id");
    expect(sanitizeUrl("/a/123?x")).toBe("/a/:id");
    expect(sanitizeUrl("app:///_next/static/chunks/page.js")).toBe("app:///_next/static/chunks/page.js");
  });

  it("sanitizes transaction names", () => {
    expect(sanitizeTransactionName(`GET /patients/${UUID}?x=1`)).toBe("GET /patients/:id");
    expect(sanitizeTransactionName("/patients/[id]")).toBe("/patients/[id]");
    expect(sanitizeTransactionName("middleware GET")).toBe("middleware GET");
    expect(sanitizeTransactionName("Ama Mensah's chart")).toBe("[filtered]");
    expect(sanitizeTransactionName("load 0241234567")).toBe("load :id");
  });
});

describe("Sentry error filter", () => {
  const event = {
    event_id: "0123456789abcdef0123456789abcdef",
    timestamp: 1_700_000_000,
    level: "error",
    platform: "javascript",
    environment: "test",
    release: "abc123",
    server_name: "pms-web-7d9f",
    message: "Patient Ama Mensah 0241234567 allergic to penicillin",
    logentry: { message: "Saved note for %s", params: ["Ama"] },
    exception: {
      values: [
        {
          type: "TypeError",
          value: "Cannot read diagnosis 'HIV positive' of patient 3f2a9c1e",
          mechanism: { type: "onerror", handled: false, data: { url: "x?y" } },
          stacktrace: {
            frames: [
              {
                filename: `https://pms.test/_next/static/chunks/app/patients/${UUID}/page.js?v=1`,
                module: "app/patients/page",
                function: "renderNotes",
                lineno: 10,
                colno: 5,
                in_app: true,
                vars: { name: "Ama Mensah" },
                pre_context: ["const name = 'Ama'"],
                context_line: "throw new Error(name)",
                post_context: ["}"],
                abs_path: "https://pms.test/x?token=1",
              },
            ],
          },
        },
      ],
    },
    extra: { access_token: "eyJsecret", note: "clinical text" },
    user: { id: "u1", email: "ama@example.com", ip_address: "10.0.0.1" },
    request: {
      method: "post",
      url: `https://pms.test/patients/${UUID}/notes?phone=0241234567`,
      headers: { Cookie: "s=1", Authorization: "Bearer x", Referer: "https://pms.test/?q=ama" },
      cookies: { s: "1" },
      query_string: "phone=0241234567",
      data: { note: "clinical text" },
    },
    contexts: {
      os: { name: "Windows", version: "10" },
      browser: { name: "Chrome", version: "130.0" },
      device: { family: "Desktop", model: "Ama's laptop", memory_size: 8 },
      culture: { locale: "en-GH", timezone: "Africa/Accra" },
      app: { app_memory: 1 },
      trace: { trace_id: "0123456789abcdef0123456789abcdef", span_id: "0123456789abcdef", data: { "url.full": "https://x/?q=1" } },
      state: { redux: { patient: "Ama" } },
    },
    tags: { handled: false, "patient.name": "Ama", runtime: "node", level: "error", url: "/x?q" },
    fingerprint: ["Ama"],
    modules: { react: "19" },
    breadcrumbs: [
      { type: "default", category: "console", level: "log", message: "patient Ama", data: { arguments: ["Ama"] } },
      { type: "default", category: "ui.click", message: "button#delete-Ama", timestamp: 1 },
      { type: "http", category: "fetch", level: "info", timestamp: 2, data: { method: "GET", url: `/api/pms/patients/${UUID}?phone=0241234567`, status_code: 500, request_body_size: 3 } },
      { type: "navigation", category: "navigation", timestamp: 3, data: { from: `/patients/${UUID}?t=1`, to: "/visits/42#x" } },
    ],
  };

  it("rebuilds the event from allowlisted fields", () => {
    const out = filterSentryEvent(structuredClone(event)) as Record<string, unknown>;
    expect(out).toEqual({
      event_id: event.event_id,
      timestamp: event.timestamp,
      level: "error",
      platform: "javascript",
      environment: "test",
      release: "abc123",
      sdk: { settings: { infer_ip: "never" } },
      message: "[filtered]",
      logentry: { message: "Saved note for %s" },
      exception: {
        values: [
          {
            type: "TypeError",
            value: "[filtered]",
            mechanism: { type: "onerror", handled: false },
            stacktrace: {
              frames: [
                {
                  filename: "https://pms.test/_next/static/chunks/app/patients/:id/page.js",
                  module: "app/patients/page",
                  function: "renderNotes",
                  lineno: 10,
                  colno: 5,
                  in_app: true,
                },
              ],
            },
          },
        ],
      },
      request: { method: "POST", url: "/patients/:id/notes" },
      contexts: {
        os: { name: "Windows", version: "10" },
        browser: { name: "Chrome", version: "130.0" },
        device: { family: "Desktop" },
        trace: { trace_id: "0123456789abcdef0123456789abcdef", span_id: "0123456789abcdef" },
      },
      tags: { handled: false, runtime: "node", level: "error" },
      breadcrumbs: [
        { type: "http", category: "fetch", level: "info", timestamp: 2, data: { method: "GET", url: "/api/pms/patients/:id", status_code: 500 } },
        { type: "navigation", category: "navigation", timestamp: 3, data: { from: "/patients/:id", to: "/visits/:id" } },
      ],
    });
    const text = serialized(out);
    for (const leak of ["Ama", "0241234567", "HIV", "penicillin", "eyJsecret", "clinical", UUID, "Bearer", "10.0.0.1", "pms-web-7d9f"])
      expect(text).not.toContain(leak);
  });

  it("filters every message; keeps a log template only when it had parameters", () => {
    expect(filterSentryEvent({ message: "checkout.retry_exhausted" })).toEqual({ sdk: { settings: { infer_ip: "never" } }, message: "[filtered]" });
    expect(filterSentryEvent({ message: { message: "Retry failed for Ama" } })).toMatchObject({ message: "[filtered]" });
    expect(filterSentryEvent({ logentry: { message: "Ama Mensah missed dialysis" } })).toMatchObject({ logentry: { message: "[filtered]" } });
    expect(filterSentryEvent({ logentry: { message: "Ama Mensah missed dialysis", params: [] } })).toMatchObject({ logentry: { message: "[filtered]" } });
    const kept = filterSentryEvent({ logentry: { message: "Sync failed for %s", params: ["Ama"] } });
    expect(kept).toMatchObject({ logentry: { message: "Sync failed for %s" } });
    expect(serialized(kept)).not.toContain("Ama");
  });

  it("drops non-error events and anything the filter cannot read", () => {
    expect(filterSentryEvent({ type: "transaction" })).toBeNull();
    expect(filterSentryEvent({ type: "feedback" })).toBeNull();
    const hostile = {};
    Object.defineProperty(hostile, "exception", { get: () => { throw new Error("boom"); }, enumerable: true });
    expect(filterSentryEvent(hostile)).toBeNull();
  });

  it("caps breadcrumbs", () => {
    const breadcrumbs = Array.from({ length: 50 }, (_, i) => ({ category: "fetch", timestamp: i }));
    const out = filterSentryEvent({ breadcrumbs }) as { breadcrumbs: unknown[] };
    expect(out.breadcrumbs).toHaveLength(MAX_BREADCRUMBS);
  });
});

describe("Sentry breadcrumbs", () => {
  it("drops console and ui breadcrumbs, keeps sanitized http and navigation", () => {
    expect(filterSentryBreadcrumb({ category: "console", message: "x" })).toBeNull();
    expect(filterSentryBreadcrumb({ category: "ui.click", message: "div.patient-Ama" })).toBeNull();
    expect(filterSentryBreadcrumb({ category: "ui.input" })).toBeNull();
    expect(filterSentryBreadcrumb({ message: "no category" })).toBeNull();
    expect(
      filterSentryBreadcrumb({ type: "http", category: "xhr", message: "m", data: { method: "post", url: "https://api.test/v1/patients/42?q=Ama", status_code: 201, body: "Ama" } }),
    ).toEqual({ type: "http", category: "xhr", data: { method: "POST", url: "https://api.test/v1/patients/:id", status_code: 201 } });
  });
});

describe("Sentry transaction filter", () => {
  it("sanitizes the name, spans and data", () => {
    const out = filterSentryTransaction({
      type: "transaction",
      transaction: `GET /patients/${UUID}`,
      transaction_info: { source: "url" },
      start_timestamp: 1,
      timestamp: 2,
      request: { url: `https://pms.test/patients/${UUID}?phone=0241234567`, headers: { cookie: "x" } },
      contexts: { trace: { trace_id: "0123456789abcdef0123456789abcdef", span_id: "0123456789abcdef", op: "pageload", data: { "sentry.op": "pageload", url: `https://pms.test/patients/${UUID}?q=1`, "http.query": "?q=1", "user_agent.original": "UA" } } },
      spans: [
        { span_id: "1111111111111111", op: "http.client", description: `GET https://api.test/v1/patients/${UUID}?phone=0241234567`, data: { "http.method": "GET", "http.response.status_code": 200, "url.query": "?phone=1", "http.query": "phone=1", url: "https://api.test/v1/patients/42?x" }, start_timestamp: 1, timestamp: 2 },
        { span_id: "2222222222222222", op: "navigation", description: `/patients/${UUID}?q=1` },
        { span_id: "3333333333333333", op: "resource.script", description: "https://cdn.test/x.js?token=1" },
        { span_id: "4444444444444444", op: "ui.react.render", description: "PatientCard Ama" },
        { span_id: "5555555555555555", op: "db", description: "SELECT * FROM patients WHERE name='Ama'" },
      ],
      measurements: { lcp: { value: 1200, unit: "millisecond" }, "bad name": { value: 1 } },
    }) as Record<string, unknown>;
    expect(out).toMatchObject({
      type: "transaction",
      transaction: "GET /patients/:id",
      request: { url: "/patients/:id" },
      contexts: { trace: { op: "pageload", data: { "sentry.op": "pageload", url: "https://pms.test/patients/:id" } } },
      spans: [
        { span_id: "1111111111111111", op: "http.client", description: "GET https://api.test/v1/patients/:id", data: { "http.method": "GET", "http.response.status_code": 200, url: "https://api.test/v1/patients/:id" } },
        { span_id: "2222222222222222", op: "navigation", description: "/patients/:id" },
        { span_id: "3333333333333333", op: "resource.script" },
        { span_id: "4444444444444444", op: "ui.react.render" },
        { span_id: "5555555555555555", op: "db" },
      ],
      measurements: { lcp: { value: 1200, unit: "millisecond" } },
    });
    const text = serialized(out);
    for (const leak of [UUID, "0241234567", "phone", "Ama", "token", "SELECT", "UA"]) expect(text).not.toContain(leak);
  });

  it("drops non-transaction events", () => {
    expect(filterSentryTransaction({ type: undefined })).toBeNull();
  });
});

describe("Sentry SDK options", () => {
  it("collects nothing automatically and filters every event type", () => {
    const options = browserSentryOptions(publicObservabilitySettings({ ...PROD, PUBLIC_SENTRY_DSN: DSN, PUBLIC_APP_ENV: "test", SENTRY_RELEASE: "abc" }))!;
    expect(options).toMatchObject({
      dsn: DSN,
      environment: "test",
      release: "abc",
      traceLifecycle: "static",
      attachStacktrace: false,
      replaysSessionSampleRate: 0,
      replaysOnErrorSampleRate: 0,
      dataCollection: SENTRY_DATA_COLLECTION,
      beforeSend: filterSentryEvent,
      beforeSendTransaction: filterSentryTransaction,
      beforeBreadcrumb: filterSentryBreadcrumb,
    });
    expect(options).not.toHaveProperty("tracesSampleRate");
    expect(options.beforeSendLog()).toBeNull();
    expect(options.beforeSendMetric()).toBeNull();
    expect(Object.values(SENTRY_DATA_COLLECTION).every((v) => v === false || v === 0 || (Array.isArray(v) ? v.length === 0 : Object.values(v).every((x) => x === false)))).toBe(true);
    expect(
      withoutBlockedIntegrations(
        ["Replay", "Feedback", "LocalVariables", "ContextLines", "BrowserSession", "ProcessSession", "HttpClient", "CaptureConsole", "Breadcrumbs"].map((name) => ({ name })),
      ).map((i) => i.name),
    ).toEqual(["Breadcrumbs"]);
    expect(serverSentryOptions({ ...PROD, SENTRY_DSN: DSN, SENTRY_TRACES_SAMPLE_RATE: "0.9" })).toMatchObject({ tracesSampleRate: 0.2 });
  });
});

describe("PostHog", () => {
  const url = `https://pms.test/patients/${UUID}/notes?phone=0241234567&token=abc&utm_source=x`;
  const event = {
    uuid: "0190a0b0-0000-7000-8000-000000000000",
    event: "$pageview",
    timestamp: new Date(0),
    properties: {
      token: KEY,
      distinct_id: "anon-1",
      $session_id: "s1",
      $current_url: url,
      $pathname: `/patients/${UUID}/notes`,
      $host: "pms.test",
      title: "Ama Mensah — notes",
      $referrer: "https://mail.example/?q=Ama",
      $referring_domain: "mail.example",
      $initial_referrer: "https://mail.example/",
      $session_entry_url: url,
      $session_entry_pathname: `/patients/${UUID}/notes`,
      $session_entry_referrer: "https://mail.example/",
      $session_entry_referring_domain: "mail.example",
      $session_entry_utm_source: "x",
      $session_entry_gclid: "g1",
      $prev_pageview_pathname: "/visits/42",
      $prev_pageview_duration: 3,
      utm_source: "x",
      utm_campaign: "c",
      gclid: "g",
      fbclid: "f",
      msclkid: "m",
      $raw_user_agent: "Mozilla/5.0",
      $ip: "10.0.0.1",
      $browser: "Chrome",
      $os: "Windows",
      custom_note: "Ama Mensah",
      $elements_chain: "div.patient",
      app_env: "/patients/123?x=1",
    },
    $set: { $current_url: url, $referrer: "https://mail.example/" },
    $set_once: {
      $initial_current_url: url,
      $initial_pathname: `/patients/${UUID}/notes`,
      $initial_referrer: "https://mail.example/?q=Ama",
      $initial_referring_domain: "mail.example",
      $initial_utm_source: "x",
      $initial_gclid: "g",
      $initial_host: "pms.test",
    },
  };

  it("sanitizes every URL/path at every level and drops referrers, campaign params, IP and UA", () => {
    const out = filterPostHogEvent(structuredClone(event)) as typeof event;
    expect(out.properties).toEqual({
      token: KEY,
      distinct_id: "anon-1",
      $session_id: "s1",
      $current_url: "https://pms.test/patients/:id/notes",
      $pathname: "/patients/:id/notes",
      $host: "pms.test",
      $session_entry_url: "https://pms.test/patients/:id/notes",
      $session_entry_pathname: "/patients/:id/notes",
      $prev_pageview_pathname: "/visits/:id",
      $prev_pageview_duration: 3,
      $browser: "Chrome",
      $os: "Windows",
      app_env: "/patients/:id",
    });
    expect(out.$set).toEqual({ $current_url: "https://pms.test/patients/:id/notes" });
    expect(out.$set_once).toEqual({
      $initial_current_url: "https://pms.test/patients/:id/notes",
      $initial_pathname: "/patients/:id/notes",
      $initial_host: "pms.test",
    });
    const text = serialized(out);
    for (const leak of [UUID, "0241234567", "token=abc", "utm", "mail.example", "Ama", "10.0.0.1", "Mozilla", "g1", "clid"])
      expect(text).not.toContain(leak);
  });

  it("only lets allowlisted events through", () => {
    expect(filterPostHogEvent({ event: "$autocapture", properties: {} })).toBeNull();
    expect(filterPostHogEvent({ event: "$exception", properties: {} })).toBeNull();
    expect(filterPostHogEvent({ event: "$snapshot", properties: {} })).toBeNull();
    expect(filterPostHogEvent(null)).toBeNull();
    expect(filterPostHogEvent({ event: "signed_in", properties: {} }, { allowedEvents: ["signed_in"] })).toMatchObject({ event: "signed_in" });
  });

  it("disables everything but manual pageviews", () => {
    const options = posthogOptions(publicObservabilitySettings({ ...PROD, PUBLIC_POSTHOG_HOST: HOST, PUBLIC_POSTHOG_KEY: KEY }))!;
    expect(options).toMatchObject({
      api_host: HOST,
      persistence: "memory",
      person_profiles: "never",
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      disable_session_recording: true,
      disable_surveys: true,
      advanced_disable_flags: true,
      advanced_disable_feature_flags: true,
      disable_external_dependency_loading: true,
      save_referrer: false,
      save_campaign_params: false,
      respect_dnt: true,
    });
    expect(options.before_send({ event: "$autocapture" })).toBeNull();
    expect(options.before_send({ event: "$pageview", properties: { $current_url: url } })).toEqual({
      event: "$pageview",
      properties: { $current_url: "https://pms.test/patients/:id/notes" },
    });
  });
});

describe("sentryBuildSettings", () => {
  const upload = {
    SENTRY_AUTH_TOKEN: "t",
    SENTRY_URL: "https://sentry.test.medapp.example",
    SENTRY_ORG: "medapp",
    SENTRY_PROJECT: "pms-web",
    SENTRY_RELEASE: "0123abcd",
  };
  it("is null without a token, so the upload plugin is never applied", () => {
    expect(sentryBuildSettings({ SENTRY_URL: "https://sentry.test.medapp.example" })).toBeNull();
    expect(sentryBuildSettings({ SENTRY_AUTH_TOKEN: "  " })).toBeNull();
  });

  it("requires a self-hosted SENTRY_URL when a token is present", () => {
    for (const SENTRY_URL of [undefined, "", "not a url", "https://sentry.io", "https://de.sentry.io/", "http://sentry.test.medapp.example", "https://u:p@sentry.test.medapp.example"])
      expect(() => sentryBuildSettings({ ...upload, SENTRY_URL })).toThrow(/SENTRY_URL/);
  });

  it("passes the self-hosted URL, org, project and release through", () => {
    expect(
      sentryBuildSettings({
        SENTRY_AUTH_TOKEN: "sntrys_x",
        SENTRY_URL: "https://sentry.test.medapp.example",
        SENTRY_ORG: "medapp",
        SENTRY_PROJECT: "pms-web",
        SENTRY_RELEASE: "0123abcd",
      }),
    ).toEqual({
      sentryUrl: "https://sentry.test.medapp.example/",
      authToken: "sntrys_x",
      org: "medapp",
      project: "pms-web",
      release: "0123abcd",
    });
    expect(sentryBuildSettings({ ...upload, SENTRY_URL: "http://127.0.0.1:9" })?.sentryUrl).toBe("http://127.0.0.1:9/");
  });

  it("builds withSentryConfig options only for a configured self-hosted upload", () => {
    expect(sentryUploadOptions({ SENTRY_URL: "https://sentry.test.medapp.example" })).toBeNull();
    expect(() => sentryUploadOptions({ ...upload, SENTRY_URL: undefined })).toThrow(/SENTRY_URL/);
    expect(sentryUploadOptions(upload)).toEqual({
      sentryUrl: "https://sentry.test.medapp.example/",
      org: "medapp",
      project: "pms-web",
      authToken: "t",
      release: { name: "0123abcd", create: true, finalize: true, setCommits: false, deploy: false },
      sourcemaps: { deleteSourcemapsAfterUpload: true },
      telemetry: false,
      silent: true,
    });
  });

  it("requires org, project and release when a token is present", () => {
    expect(() => sentryBuildSettings({ ...upload, SENTRY_RELEASE: "" })).toThrow(/SENTRY_RELEASE is missing/);
    expect(() => sentryBuildSettings({ ...upload, SENTRY_ORG: undefined, SENTRY_PROJECT: "bad/slug" })).toThrow(/SENTRY_ORG, SENTRY_PROJECT are missing/);
  });
});

describe("whenPublicSettingsReady", () => {
  const meta = { getAttribute: () => JSON.stringify({ posthogKey: KEY, posthogHost: HOST }) };
  function doc(found: boolean, readyState: string) {
    const listeners: Array<() => void> = [];
    return {
      listeners,
      readyState,
      querySelector: () => (found ? meta : null),
      addEventListener: (_: string, listener: () => void) => void listeners.push(listener),
    };
  }

  it("starts immediately when the meta tag is parsed or the document is complete", () => {
    for (const d of [doc(true, "loading"), doc(false, "interactive")]) {
      const start = vi.fn();
      whenPublicSettingsReady(d, start);
      expect(start).toHaveBeenCalledTimes(1);
    }
    const start = vi.fn();
    whenPublicSettingsReady(doc(true, "complete"), start);
    expect(start.mock.calls[0][0]).toMatchObject({ posthogKey: KEY, posthogHost: HOST });
  });

  it("waits for DOMContentLoaded while the head is still being parsed", () => {
    const d = doc(false, "loading");
    const start = vi.fn();
    whenPublicSettingsReady(d, start);
    expect(start).not.toHaveBeenCalled();
    d.listeners[0]();
    expect(start).toHaveBeenCalledTimes(1);
    whenPublicSettingsReady(null, start);
    expect(start).toHaveBeenCalledTimes(1);
  });
});

describe("createPageviewAnalytics", () => {
  function fakeSdk() {
    return { init: vi.fn(), capture: vi.fn(), register: vi.fn(), reset: vi.fn() };
  }
  const on = () => publicObservabilitySettings({ ...PROD, PUBLIC_POSTHOG_HOST: HOST, PUBLIC_POSTHOG_KEY: KEY, PUBLIC_APP_ENV: "test" });
  const url = () => `https://pms.test/patients/${UUID}?phone=0241234567`;

  it("does nothing until both key and host are configured", () => {
    const sdk = fakeSdk();
    const analytics = createPageviewAnalytics(sdk, () => publicObservabilitySettings({ ...PROD, PUBLIC_POSTHOG_KEY: KEY }), url);
    analytics.pageview();
    analytics.reset();
    analytics.sessionChanged("a");
    analytics.sessionChanged("b");
    expect(analytics.start()).toBe(false);
    for (const fn of Object.values(sdk)) expect(fn).not.toHaveBeenCalled();
  });

  it("initialises once, registers app_env and sends a sanitized pageview", () => {
    const sdk = fakeSdk();
    const analytics = createPageviewAnalytics(sdk, on, url);
    analytics.pageview();
    analytics.pageview();
    expect(sdk.init).toHaveBeenCalledTimes(1);
    expect(sdk.init.mock.calls[0][0]).toBe(KEY);
    expect(sdk.init.mock.calls[0][1]).toMatchObject({ api_host: HOST, persistence: "memory" });
    expect(sdk.register).toHaveBeenCalledWith({ app_env: "test" });
    expect(sdk.capture).toHaveBeenCalledWith("$pageview", { $current_url: "https://pms.test/patients/:id" });
  });

  it("resets on sign-out and when the signed-in session changes, not on hydration", () => {
    const sdk = fakeSdk();
    const analytics = createPageviewAnalytics(sdk, on, url);
    analytics.start();
    analytics.sessionChanged("scope-a"); // hydrated on page load
    expect(sdk.reset).not.toHaveBeenCalled();
    analytics.reset(); // explicit sign-out
    analytics.sessionChanged(null); // the store then clears the identity
    expect(sdk.reset).toHaveBeenCalledTimes(1);
    analytics.reset(); // a second sign-out path in the same signed-out state
    expect(sdk.reset).toHaveBeenCalledTimes(1);
    expect(sdk.reset).toHaveBeenCalledWith(true);
    analytics.sessionChanged("scope-b"); // next person signs in
    expect(sdk.reset).toHaveBeenCalledTimes(2);
    analytics.sessionChanged("scope-c"); // switched account without signing out
    expect(sdk.reset).toHaveBeenCalledTimes(3);
    analytics.sessionChanged("scope-c");
    expect(sdk.reset).toHaveBeenCalledTimes(3);
    expect(sdk.register).toHaveBeenCalledTimes(4);
    analytics.sessionChanged(null); // store clears first, handler resets after
    analytics.reset();
    expect(sdk.reset).toHaveBeenCalledTimes(4);
  });
});
