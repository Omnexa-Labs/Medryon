/**
 * Observability policy shared by the portals: runtime settings for the
 * self-hosted Sentry and PostHog Cloud services, and the allowlist filters applied
 * to everything either SDK sends.
 *
 * - Explicit endpoints only. PostHog US/EU Cloud ingestion is supported;
 *   Sentry stays self-hosted. Neither SDK has an implicit vendor endpoint.
 * - Runtime settings. One image is promoted across environments, so nothing
 *   here is baked at build time: the server reads `PUBLIC_*` variables per
 *   request (`publicObservabilitySettings`), renders them into a
 *   `<meta name="medapp-observability">` tag, and the browser reads them back
 *   (`readPublicSettings`). CSP origins come from the same settings.
 * - Allowlist filtering. Outbound events are rebuilt from allowlisted fields
 *   only: no clinical content, no credentials, no query strings, no record
 *   ids in paths. A filter that throws drops the event.
 *
 * Zero runtime dependencies: SDK shapes are described structurally, so the
 * portals pass these functions straight into `@sentry/nextjs` and
 * `posthog-js`.
 */

export type ObservabilityEnv = Readonly<Record<string, string | undefined>>;

export const OBSERVABILITY_META_NAME = "medapp-observability";
export const MAX_TRACES_SAMPLE_RATE = 0.2;
export const MAX_BREADCRUMBS = 30;
const FILTERED = "[filtered]";

// ── settings ────────────────────────────────────────────────────────────────

/** Browser-visible settings; contains no secrets by construction. */
export interface PublicObservabilitySettings {
  appEnv?: string;
  release?: string;
  /** Sentry DSN (public key only). Sentry stays off without it. */
  sentryDsn?: string;
  /** 0 (default) disables tracing; clamped to `MAX_TRACES_SAMPLE_RATE`. */
  tracesSampleRate: number;
  /** PostHog project key; only set when `posthogHost` is set too. */
  posthogKey?: string;
  /** PostHog origin, e.g. `https://posthog.test.medapp.example`. */
  posthogHost?: string;
}

export interface ServerSentrySettings {
  dsn?: string;
  environment?: string;
  release?: string;
  tracesSampleRate: number;
}

const ENV_NAME = /^[A-Za-z0-9_.-]{1,64}$/;
// Sentry release names: no slashes, whitespace or control characters.
const RELEASE = /^[A-Za-z0-9_.+@:-]{1,200}$/;
// Project API keys only. `phx_` personal API keys are secrets and refused.
const POSTHOG_KEY = /^(?!phx_)[A-Za-z0-9_-]{8,128}$/;

function clean(value: string | undefined, pattern: RegExp): string | undefined {
  const trimmed = value?.trim();
  return trimmed && pattern.test(trimmed) ? trimmed : undefined;
}

function isLocalHost(hostname: string): boolean {
  return ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
}

/** The vendors' SaaS domains; self-hosted deployments never use these. */
function isSaasHost(hostname: string): boolean {
  return ["sentry.io", "posthog.com"].some(
    (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
  );
}

/**
 * An https URL on our own infrastructure. Plain http is accepted only for a
 * loopback host and only when `allowLocalHttp` (development) is set.
 */
function selfHostedUrl(value: string | undefined, allowLocalHttp: boolean, allowPostHogCloud = false): URL | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  const secure =
    url.protocol === "https:" ||
    (url.protocol === "http:" && allowLocalHttp && isLocalHost(url.hostname));
  if (!secure || url.password || url.search || url.hash) return null;
  const cloudIngest = ["us.i.posthog.com", "eu.i.posthog.com"].includes(url.hostname);
  if (isSaasHost(url.hostname) && !(allowPostHogCloud && cloudIngest)) return null;
  return url;
}

/**
 * A DSN of the form `https://<public key>@<host>[/<prefix>]/<project id>`.
 * Legacy DSNs carrying a secret key (`key:secret@`) are refused.
 */
export function parseSentryDsn(
  value: string | undefined,
  options: { allowLocalHttp?: boolean } = {},
): string | undefined {
  const url = selfHostedUrl(value, options.allowLocalHttp ?? false);
  if (!url || !/^[A-Za-z0-9]{8,64}$/.test(url.username)) return undefined;
  if (!/^(\/[A-Za-z0-9_.-]+)*\/\d+$/.test(url.pathname)) return undefined;
  return url.href;
}

/** A PostHog origin (no path, query or credentials); returns the origin. */
export function parsePostHogHost(
  value: string | undefined,
  options: { allowLocalHttp?: boolean } = {},
): string | undefined {
  const url = selfHostedUrl(value, options.allowLocalHttp ?? false, true);
  if (!url || url.username || url.pathname !== "/") return undefined;
  return url.origin;
}

/** Parses a sample rate; 0 when unset or invalid, never above the cap. */
export function parseSampleRate(value: string | number | undefined): number {
  const rate = typeof value === "number" ? value : Number.parseFloat(value ?? "");
  if (!Number.isFinite(rate) || rate <= 0) return 0;
  return Math.min(rate, MAX_TRACES_SAMPLE_RATE);
}

export interface SettingsOptions {
  /**
   * Accept `http://localhost` (and 127.0.0.1 / [::1]) DSNs and hosts.
   * Defaults to `env.NODE_ENV !== "production"`, i.e. local development only.
   */
  allowLocalHttp?: boolean;
}

function localHttpAllowed(env: ObservabilityEnv, options: SettingsOptions): boolean {
  return options.allowLocalHttp ?? env.NODE_ENV !== "production";
}

/**
 * Reads the public settings from the environment at call time. Call it per
 * request (root layout, proxy) — never at module scope — so promoted images
 * pick up the target environment's values.
 */
export function publicObservabilitySettings(
  env: ObservabilityEnv,
  options: SettingsOptions = {},
): PublicObservabilitySettings {
  const allowLocalHttp = localHttpAllowed(env, options);
  const settings: PublicObservabilitySettings = {
    tracesSampleRate: parseSampleRate(env.PUBLIC_SENTRY_TRACES_SAMPLE_RATE),
  };
  const appEnv = clean(env.PUBLIC_APP_ENV, ENV_NAME);
  if (appEnv) settings.appEnv = appEnv;
  const release = clean(env.SENTRY_RELEASE, RELEASE);
  if (release) settings.release = release;
  const dsn = parseSentryDsn(env.PUBLIC_SENTRY_DSN, { allowLocalHttp });
  if (dsn) settings.sentryDsn = dsn;
  const key = clean(env.PUBLIC_POSTHOG_KEY, POSTHOG_KEY);
  const host = parsePostHogHost(env.PUBLIC_POSTHOG_HOST, { allowLocalHttp });
  // PostHog stays off unless both its project key and explicit host are configured.
  if (key && host) {
    settings.posthogKey = key;
    settings.posthogHost = host;
  }
  return settings;
}

/**
 * Server-side Sentry: `SENTRY_DSN` falling back to `PUBLIC_SENTRY_DSN` (both
 * https, self-hosted); `SENTRY_ENVIRONMENT` falling back to `PUBLIC_APP_ENV`;
 * `SENTRY_RELEASE` (the image bakes the build's value; a runtime value wins).
 */
export function serverSentrySettings(
  env: ObservabilityEnv,
  options: SettingsOptions = {},
): ServerSentrySettings {
  const allowLocalHttp = localHttpAllowed(env, options);
  return {
    dsn:
      parseSentryDsn(env.SENTRY_DSN, { allowLocalHttp }) ??
      parseSentryDsn(env.PUBLIC_SENTRY_DSN, { allowLocalHttp }),
    environment:
      clean(env.SENTRY_ENVIRONMENT, ENV_NAME) ?? clean(env.PUBLIC_APP_ENV, ENV_NAME),
    release: clean(env.SENTRY_RELEASE, RELEASE),
    tracesSampleRate: parseSampleRate(
      env.SENTRY_TRACES_SAMPLE_RATE ?? env.PUBLIC_SENTRY_TRACES_SAMPLE_RATE,
    ),
  };
}

/** JSON for the meta tag's `content` attribute (React escapes it). */
export function serializePublicSettings(settings: PublicObservabilitySettings): string {
  return JSON.stringify({
    appEnv: settings.appEnv,
    release: settings.release,
    sentryDsn: settings.sentryDsn,
    tracesSampleRate: settings.tracesSampleRate || undefined,
    posthogKey: settings.posthogKey,
    posthogHost: settings.posthogHost,
  });
}

/**
 * Parses the meta tag content, re-validating every value (shape, https,
 * Sentry SaaS refusal and PostHog Cloud allowlist). Loopback http is accepted here because only a development
 * server can have emitted it.
 */
export function parsePublicSettings(
  content: string | null | undefined,
): PublicObservabilitySettings {
  let raw: unknown = null;
  try {
    raw = content ? JSON.parse(content) : null;
  } catch {
    raw = null;
  }
  const value = isRecord(raw) ? raw : {};
  const text = (key: string) =>
    typeof value[key] === "string" ? (value[key] as string) : undefined;
  const rate = value.tracesSampleRate;
  return publicObservabilitySettings({
    PUBLIC_APP_ENV: text("appEnv"),
    SENTRY_RELEASE: text("release"),
    PUBLIC_SENTRY_DSN: text("sentryDsn"),
    PUBLIC_SENTRY_TRACES_SAMPLE_RATE: typeof rate === "number" ? String(rate) : undefined,
    PUBLIC_POSTHOG_KEY: text("posthogKey"),
    PUBLIC_POSTHOG_HOST: text("posthogHost"),
  }, { allowLocalHttp: true });
}

interface DocumentLike {
  querySelector(selector: string): { getAttribute(name: string): string | null } | null;
}

/** Browser side: reads the settings the root layout rendered into `<head>`. */
export function readPublicSettings(doc?: DocumentLike | null): PublicObservabilitySettings {
  const meta = doc?.querySelector(`meta[name="${OBSERVABILITY_META_NAME}"]`);
  return parsePublicSettings(meta?.getAttribute("content"));
}

/**
 * `connect-src` additions for the configured services (none by default).
 * PostHog runs with external script loading disabled, so no `script-src`
 * origin is ever needed.
 */
export function observabilityCsp(
  source: ObservabilityEnv | PublicObservabilitySettings,
): { connectSrc: string[] } {
  const settings =
    "tracesSampleRate" in source && typeof source.tracesSampleRate === "number"
      ? (source as PublicObservabilitySettings)
      : publicObservabilitySettings(source as ObservabilityEnv);
  const connectSrc: string[] = [];
  if (settings.sentryDsn) connectSrc.push(new URL(settings.sentryDsn).origin);
  if (settings.posthogKey && settings.posthogHost) {
    connectSrc.push(settings.posthogHost);
    const cloudAssets: Record<string, string> = {
      "https://us.i.posthog.com": "https://us-assets.i.posthog.com",
      "https://eu.i.posthog.com": "https://eu-assets.i.posthog.com",
    };
    if (cloudAssets[settings.posthogHost]) connectSrc.push(cloudAssets[settings.posthogHost]);
  }
  return { connectSrc: [...new Set(connectSrc)] };
}

// ── build-time source-map upload ────────────────────────────────────────────

export interface SentryBuildSettings {
  sentryUrl: string;
  authToken: string;
  org: string;
  project: string;
  release: string;
}

const SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

/**
 * Source-map upload settings for `withSentryConfig`, or null when no
 * `SENTRY_AUTH_TOKEN` is present — then the plugin is not applied at all and
 * the build makes no Sentry requests. With a token, `SENTRY_URL` must name our
 * self-hosted Sentry (https; http only for a loopback host) and `SENTRY_ORG`,
 * `SENTRY_PROJECT` and `SENTRY_RELEASE` must be set; anything else throws so
 * the build fails instead of uploading to sentry.io or to no release.
 */
export function sentryBuildSettings(env: ObservabilityEnv): SentryBuildSettings | null {
  const authToken = env.SENTRY_AUTH_TOKEN?.trim();
  if (!authToken) return null;
  let url: URL | null = null;
  try {
    url = env.SENTRY_URL?.trim() ? new URL(env.SENTRY_URL.trim()) : null;
  } catch {
    url = null;
  }
  const valid =
    url !== null &&
    (url.protocol === "https:" || (url.protocol === "http:" && isLocalHost(url.hostname))) &&
    !isSaasHost(url.hostname) &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash;
  if (!url || !valid)
    throw new Error(
      "SENTRY_AUTH_TOKEN is set but SENTRY_URL is missing or is not a self-hosted " +
        "https URL (e.g. https://sentry.test.medapp.example). Source maps are only " +
        "uploaded to our own Sentry: set SENTRY_URL or remove the token.",
    );
  const org = clean(env.SENTRY_ORG, SLUG);
  const project = clean(env.SENTRY_PROJECT, SLUG);
  const release = clean(env.SENTRY_RELEASE, RELEASE);
  const missing = [
    org ? null : "SENTRY_ORG",
    project ? null : "SENTRY_PROJECT",
    release ? null : "SENTRY_RELEASE",
  ].filter(Boolean);
  if (missing.length)
    throw new Error(
      `SENTRY_AUTH_TOKEN is set but ${missing.join(", ")} ${missing.length > 1 ? "are" : "is"} ` +
        "missing or invalid. Source maps are uploaded for one release of one project: " +
        "set them or remove the token.",
    );
  return { sentryUrl: url.href, authToken, org: org!, project: project!, release: release! };
}

/**
 * `withSentryConfig` options for the self-hosted source-map upload, or null
 * (do not wrap the config) without a token. Throws like `sentryBuildSettings`.
 * Maps are uploaded for `SENTRY_RELEASE` and deleted from the build output
 * afterwards, so they are never served; no commit/deploy association (the
 * image build has no git metadata) and no SDK telemetry to Sentry SaaS.
 * Upload errors fail the build (the plugin's default `errorHandler`).
 */
export function sentryUploadOptions(env: ObservabilityEnv) {
  const build = sentryBuildSettings(env);
  if (!build) return null;
  return {
    sentryUrl: build.sentryUrl,
    org: build.org,
    project: build.project,
    authToken: build.authToken,
    release: {
      name: build.release,
      create: true,
      finalize: true,
      setCommits: false as const,
      deploy: false as const,
    },
    sourcemaps: { deleteSourcemapsAfterUpload: true },
    telemetry: false,
    silent: true,
  };
}

// ── text, path and URL sanitizers ───────────────────────────────────────────

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATIC_ASSET = /^[A-Za-z0-9_-]*[A-Za-z_-][A-Za-z0-9_-]*\.(?:js|mjs|cjs|css|map|wasm)$/;

function decode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** True for path segments that may identify a record, person or credential. */
function isIdentifierSegment(raw: string): boolean {
  const segment = decode(raw);
  if (STATIC_ASSET.test(segment)) return false;
  const digits = segment.replace(/\D/g, "").length;
  return (
    UUID.test(segment) ||
    /^\d+$/.test(segment) ||
    segment.includes("@") ||
    digits >= 3 ||
    (segment.length >= 16 && digits > 0) ||
    segment.length > 48 ||
    /[^\w.~\-()[\]:]/.test(segment)
  );
}

/**
 * Path only: no origin, query or fragment; identifier-like segments (UUIDs,
 * numbers, anything with `@`, long tokens) become `:id`. Route templates such
 * as `/patients/[id]` pass through unchanged.
 */
export function sanitizePath(input: string): string {
  let path = input;
  if (/^[a-z][a-z0-9+.-]*:/i.test(input)) {
    try {
      path = new URL(input).pathname;
    } catch {
      path = input.split(/[?#]/)[0];
    }
  } else path = input.split(/[?#]/)[0];
  return path
    .split("/")
    .map((segment) => {
      const bare = segment.split(";")[0];
      return bare && isIdentifierSegment(bare) ? ":id" : bare;
    })
    .join("/");
}

/** Scheme, host and sanitized path; drops credentials, query and fragment. */
export function sanitizeUrl(input: string): string {
  if (!/^[a-z][a-z0-9+.-]*:/i.test(input)) return sanitizePath(input);
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return FILTERED;
  }
  const path = sanitizePath(url.pathname);
  if (!url.host && !url.pathname.startsWith("/")) return `${url.protocol}${path}`;
  return `${url.protocol}//${url.host}${path}`;
}

// ── structural helpers ──────────────────────────────────────────────────────

type Rec = Record<string, unknown>;

function isRecord(value: unknown): value is Rec {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const TOKEN = /^[A-Za-z0-9_.:-]{1,64}$/;
const HEX_ID = /^[0-9a-f]{8,32}$/i;
function token(value: unknown, pattern = TOKEN): string | undefined {
  return typeof value === "string" && pattern.test(value) ? value : undefined;
}
function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
function bool(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}
function str(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}
/** Drops undefined values so the rebuilt object stays compact. */
function compact<T extends Rec>(value: T): T {
  for (const key of Object.keys(value)) if (value[key] === undefined) delete value[key];
  return value;
}
function records(value: unknown): Rec[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

// ── Sentry ──────────────────────────────────────────────────────────────────

const LEVELS = new Set(["fatal", "error", "warning", "log", "info", "debug"]);
const METHOD = /^[A-Z]{3,10}$/;
const FUNCTION_NAME = /^[\w$.<>[\]\s/:@-]{1,200}$/;
const CONTEXT_KEYS = ["os", "browser", "runtime"] as const;
/** Tags set by the SDKs that carry no user data. */
const SENTRY_TAGS = new Set(["runtime", "mechanism", "handled", "level", "environment"]);
const SPAN_DATA_TOKENS = new Set([
  "sentry.op",
  "sentry.origin",
  "sentry.source",
  "sentry.idle_span_finish_reason",
  "http.method",
  "http.request.method",
  "type",
  "next.span_type",
]);
const SPAN_DATA_NUMBERS = new Set([
  "sentry.sample_rate",
  "http.response.status_code",
  "http.status_code",
  "http.response_content_length",
  "http.response.body.size",
]);
const SPAN_DATA_URLS = new Set(["url", "http.url", "http.route", "next.route"]);

function frameFile(value: unknown): string | undefined {
  const file = str(value);
  if (!file) return undefined;
  if (/^<[\w\s]{1,32}>$/.test(file) || file === "native") return file;
  return sanitizeUrl(file);
}

/** Frames keep location only: no `vars`, `pre_context`/`context_line`/`post_context`. */
function filterFrame(frame: Rec): Rec {
  const fn = str(frame.function);
  return compact({
    filename: frameFile(frame.filename),
    module: token(frame.module, /^[\w.$:/@-]{1,200}$/),
    function: fn === undefined ? undefined : FUNCTION_NAME.test(fn) ? fn : "?",
    lineno: num(frame.lineno),
    colno: num(frame.colno),
    in_app: bool(frame.in_app),
  });
}

function filterException(exception: unknown): Rec | undefined {
  if (!isRecord(exception)) return undefined;
  const values = records(exception.values).map((value) => {
    const mechanism = isRecord(value.mechanism) ? value.mechanism : undefined;
    const frames = isRecord(value.stacktrace) ? records(value.stacktrace.frames) : [];
    return compact({
      type: token(value.type, /^[\w.$:<>-]{1,100}$/) ?? (value.type ? "Error" : undefined),
      value: value.value === undefined ? undefined : FILTERED,
      mechanism: mechanism
        ? compact({ type: token(mechanism.type), handled: bool(mechanism.handled) })
        : undefined,
      stacktrace: frames.length ? { frames: frames.map(filterFrame) } : undefined,
    });
  });
  return values.length ? { values } : undefined;
}

function filterRequest(request: unknown): Rec | undefined {
  if (!isRecord(request)) return undefined;
  const url = str(request.url);
  const method = str(request.method)?.toUpperCase();
  return compact({
    method: method && METHOD.test(method) ? method : undefined,
    url: url ? sanitizePath(url) : undefined,
  });
}

function filterTraceContext(trace: unknown): Rec | undefined {
  if (!isRecord(trace)) return undefined;
  return compact({
    trace_id: token(trace.trace_id, HEX_ID),
    span_id: token(trace.span_id, HEX_ID),
    parent_span_id: token(trace.parent_span_id, HEX_ID),
    op: token(trace.op),
    status: token(trace.status),
    origin: token(trace.origin),
    data: filterSpanData(trace.data),
  });
}

function filterContexts(contexts: unknown): Rec | undefined {
  if (!isRecord(contexts)) return undefined;
  const out: Rec = {};
  for (const key of CONTEXT_KEYS) {
    const context = contexts[key];
    if (isRecord(context))
      out[key] = compact({
        name: token(context.name, /^[\w .()/-]{1,64}$/),
        version: token(context.version, /^[\w.+-]{1,64}$/),
      });
  }
  // Device: only the family ("Desktop", "iOS"); no model, memory or boot time.
  if (isRecord(contexts.device)) {
    const family = token(contexts.device.family, /^[\w .()/-]{1,64}$/);
    if (family) out.device = { family };
  }
  const trace = filterTraceContext(contexts.trace);
  if (trace) out.trace = trace;
  if (isRecord(contexts.response) && num(contexts.response.status_code) !== undefined)
    out.response = { status_code: contexts.response.status_code };
  return Object.keys(out).length ? out : undefined;
}

function filterTags(tags: unknown): Rec | undefined {
  if (!isRecord(tags)) return undefined;
  const out: Rec = {};
  for (const [key, value] of Object.entries(tags)) {
    if (!SENTRY_TAGS.has(key)) continue;
    if (typeof value === "boolean" || num(value) !== undefined) out[key] = value;
    else if (token(value)) out[key] = value;
  }
  return Object.keys(out).length ? out : undefined;
}

function filterSpanData(data: unknown): Rec | undefined {
  if (!isRecord(data)) return undefined;
  const out: Rec = {};
  for (const [key, value] of Object.entries(data)) {
    if (SPAN_DATA_TOKENS.has(key) && token(value)) out[key] = value;
    else if (SPAN_DATA_NUMBERS.has(key) && num(value) !== undefined) out[key] = value;
    else if (SPAN_DATA_URLS.has(key) && typeof value === "string")
      out[key] = sanitizeUrl(value);
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * http spans: `GET https://api/x/1?y` → `GET https://api/x/:id`; navigation
 * and pageload spans: the sanitized path. Every other description is dropped.
 */
function spanDescription(op: string | undefined, description: unknown): string | undefined {
  const text = str(description)?.trim();
  if (!text || !op) return undefined;
  if (op === "navigation" || op === "pageload")
    return /^\S+$/.test(text) ? sanitizePath(text) : undefined;
  if (op !== "http" && !op.startsWith("http.")) return undefined;
  const match = /^([A-Z]{3,10})\s+(\S+)$/.exec(text);
  if (match) return `${match[1]} ${sanitizeUrl(match[2])}`;
  return /^\S+$/.test(text) ? sanitizeUrl(text) : undefined;
}

function filterSpan(span: Rec): Rec {
  const op = token(span.op);
  return compact({
    span_id: token(span.span_id, HEX_ID),
    trace_id: token(span.trace_id, HEX_ID),
    parent_span_id: token(span.parent_span_id, HEX_ID),
    op,
    status: token(span.status),
    origin: token(span.origin),
    start_timestamp: num(span.start_timestamp),
    timestamp: num(span.timestamp),
    exclusive_time: num(span.exclusive_time),
    description: spanDescription(op, span.description),
    data: filterSpanData(span.data),
  });
}

/**
 * Transaction names are SDK-generated (`GET /patients/123`, `/patients/[id]`,
 * `middleware GET`): paths are sanitized (`/patients/:id`, templates survive),
 * up to two identifier words are kept, anything longer becomes "[filtered]".
 */
export function sanitizeTransactionName(name: unknown): string | undefined {
  const text = str(name)?.trim();
  if (!text) return undefined;
  const parts = text.slice(0, 500).split(/\s+/);
  const words = parts.filter((part) => !part.includes("/"));
  if (parts.length > 3 || words.length > 2) return FILTERED;
  return parts
    .map((part) =>
      part.includes("/") ? sanitizeUrl(part) : /^[A-Za-z][\w.:()[\]-]{0,63}$/.test(part) ? part : ":id",
    )
    .join(" ")
    .slice(0, 200);
}

/**
 * Breadcrumbs keep type, category, level, timestamp and the data keys
 * `method`, `status_code`, `url`, `from`, `to` (URLs/paths sanitized). The
 * message is never kept. Console and UI (click/input) breadcrumbs are dropped:
 * they carry logged values and element text/selectors.
 */
export function filterSentryBreadcrumb<T extends object>(breadcrumb: T): T | null {
  try {
    const crumb = breadcrumb as Rec;
    const category = token(crumb.category);
    const type = token(crumb.type);
    if (!category && !type) return null;
    if (category === "console" || type === "console") return null;
    if (category === "ui" || category?.startsWith("ui.") || type === "ui") return null;
    const data = isRecord(crumb.data) ? crumb.data : {};
    const method = str(data.method)?.toUpperCase();
    const kept = compact({
      method: method && METHOD.test(method) ? method : undefined,
      status_code: num(data.status_code),
      url: typeof data.url === "string" ? sanitizeUrl(data.url) : undefined,
      from: typeof data.from === "string" ? sanitizePath(data.from) : undefined,
      to: typeof data.to === "string" ? sanitizePath(data.to) : undefined,
    });
    return compact({
      type,
      category,
      level: token(crumb.level) && LEVELS.has(crumb.level as string) ? crumb.level : undefined,
      timestamp: num(crumb.timestamp),
      data: Object.keys(kept).length ? kept : undefined,
    }) as T;
  } catch {
    return null;
  }
}

/**
 * Messages are never sent: `captureMessage(...)` text becomes "[filtered]".
 * A log entry keeps its template only when it was logged with parameters
 * (`log("Sync failed for %s", id)` keeps "Sync failed for %s"): the template
 * is code, the parameters are data and are always dropped.
 */
function filterMessage(event: Rec, out: Rec): void {
  const message = event.message;
  if (typeof message === "string" || isRecord(message)) out.message = FILTERED;
  const logentry = event.logentry;
  if (!isRecord(logentry)) return;
  const template = str(logentry.message);
  const parameterised = Array.isArray(logentry.params) && logentry.params.length > 0;
  out.logentry = {
    message: template && parameterised ? template.slice(0, 200) : FILTERED,
  };
}

function filterDebugMeta(debugMeta: unknown): Rec | undefined {
  if (!isRecord(debugMeta)) return undefined;
  const images = records(debugMeta.images).map((image) =>
    compact({
      type: token(image.type),
      debug_id: token(image.debug_id, /^[0-9a-f-]{32,40}$/i),
      code_file: frameFile(image.code_file),
    }),
  );
  return images.length ? { images } : undefined;
}

function rebuildEvent(event: Rec, transaction: boolean): Rec | null {
  if (event.type !== (transaction ? "transaction" : undefined)) return null;
  const sdk = isRecord(event.sdk) ? event.sdk : {};
  const out: Rec = compact({
    event_id: token(event.event_id, HEX_ID),
    timestamp: num(event.timestamp),
    start_timestamp: num(event.start_timestamp),
    level: typeof event.level === "string" && LEVELS.has(event.level) ? event.level : undefined,
    platform: token(event.platform),
    logger: token(event.logger),
    environment: token(event.environment),
    release: token(event.release, RELEASE),
    dist: token(event.dist),
    type: transaction ? "transaction" : undefined,
    // `infer_ip: never` stops the Sentry server from deriving the client IP.
    sdk: compact({
      name: token(sdk.name),
      version: token(sdk.version),
      settings: { infer_ip: "never" },
    }),
    transaction: sanitizeTransactionName(event.transaction),
    transaction_info:
      isRecord(event.transaction_info) && token(event.transaction_info.source)
        ? { source: event.transaction_info.source }
        : undefined,
    exception: filterException(event.exception),
    request: filterRequest(event.request),
    contexts: filterContexts(event.contexts),
    tags: filterTags(event.tags),
    debug_meta: filterDebugMeta(event.debug_meta),
  });
  filterMessage(event, out);
  const crumbs = records(event.breadcrumbs)
    .map((crumb) => filterSentryBreadcrumb(crumb))
    .filter((crumb): crumb is Rec => crumb !== null)
    .slice(-MAX_BREADCRUMBS);
  if (crumbs.length) out.breadcrumbs = crumbs;
  if (transaction) {
    const spans = records(event.spans).map(filterSpan);
    if (Array.isArray(event.spans)) out.spans = spans;
    if (isRecord(event.measurements)) {
      const measurements: Rec = {};
      for (const [name, value] of Object.entries(event.measurements))
        if (TOKEN.test(name) && isRecord(value) && num(value.value) !== undefined)
          measurements[name] = compact({ value: value.value, unit: token(value.unit) });
      if (Object.keys(measurements).length) out.measurements = measurements;
    }
  }
  // SDK-internal bookkeeping (span counts, etc.); removed by the SDK before
  // the envelope is serialized, never sent.
  if ("sdkProcessingMetadata" in event) out.sdkProcessingMetadata = event.sdkProcessingMetadata;
  return out;
}

/**
 * `beforeSend`: rebuilds an error event from allowlisted fields. Exception
 * values become "[filtered]"; frames keep file/function/line/column/in_app;
 * `user`, `extra`, request headers/cookies/body/query and unknown contexts
 * and tags are dropped. Returns null (drop) on any failure.
 */
export function filterSentryEvent<T extends object>(event: T): T | null {
  try {
    return rebuildEvent(event as Rec, false) as T | null;
  } catch {
    return null;
  }
}

/** `beforeSendTransaction`: same allowlist plus sanitized spans. */
export function filterSentryTransaction<T extends object>(event: T): T | null {
  try {
    return rebuildEvent(event as Rec, true) as T | null;
  } catch {
    return null;
  }
}

/**
 * Integrations that record screens, collect feedback, capture variables,
 * console output or request/response payloads, or send data that bypasses
 * `beforeSend` (release-health sessions carry the user id as `did`).
 */
const BLOCKED_INTEGRATIONS = new Set([
  "Replay",
  "ReplayCanvas",
  "Feedback",
  "FeedbackModal",
  "FeedbackScreenshot",
  "LocalVariables",
  "LocalVariablesAsync",
  "ContextLines",
  "Console",
  "ConsoleLogs",
  "CaptureConsole",
  "HttpClient",
  "ExtraErrorData",
  "ViewHierarchy",
  "BrowserProfiling",
  "BrowserSession",
  "ProcessSession",
  "Spotlight",
  "SpotlightBrowser",
]);

export function withoutBlockedIntegrations<T extends { name: string }>(integrations: T[]): T[] {
  return integrations.filter((integration) => !BLOCKED_INTEGRATIONS.has(integration.name));
}

/**
 * Sentry v11 `dataCollection`: collect nothing automatically (no user info,
 * cookies, headers, bodies, query strings, local variables or source lines).
 * v11 replaced `sendDefaultPii` with this option and defaults every field to on.
 */
export const SENTRY_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [] as never[],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 0,
} as const;

export interface SentryPolicyOptions {
  dsn: string;
  environment?: string;
  release?: string;
  tracesSampleRate?: number;
  dataCollection: typeof SENTRY_DATA_COLLECTION;
  /**
   * `static` sends spans inside transaction events, so `beforeSendTransaction`
   * filters (or drops) them. v11's default `stream` lifecycle bypasses
   * `beforeSendTransaction` and cannot drop a span.
   */
  traceLifecycle: "static";
  attachStacktrace: false;
  includeLocalVariables: false;
  maxBreadcrumbs: number;
  maxValueLength: number;
  replaysSessionSampleRate: 0;
  replaysOnErrorSampleRate: 0;
  beforeSend: typeof filterSentryEvent;
  beforeSendTransaction: typeof filterSentryTransaction;
  beforeBreadcrumb: typeof filterSentryBreadcrumb;
  /** Structured logs and metrics are never sent. */
  beforeSendLog: () => null;
  beforeSendMetric: () => null;
  integrations: typeof withoutBlockedIntegrations;
}

const dropAll = (): null => null;

function sentryPolicy(settings: ServerSentrySettings): SentryPolicyOptions | null {
  if (!settings.dsn) return null;
  const rate = parseSampleRate(settings.tracesSampleRate);
  return {
    dsn: settings.dsn,
    environment: settings.environment,
    release: settings.release,
    // Omitted (not 0) when off, so the SDKs skip tracing entirely.
    ...(rate > 0 ? { tracesSampleRate: rate } : {}),
    dataCollection: SENTRY_DATA_COLLECTION,
    traceLifecycle: "static",
    attachStacktrace: false,
    includeLocalVariables: false,
    maxBreadcrumbs: MAX_BREADCRUMBS,
    maxValueLength: 250,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    beforeSend: filterSentryEvent,
    beforeSendTransaction: filterSentryTransaction,
    beforeBreadcrumb: filterSentryBreadcrumb,
    beforeSendLog: dropAll,
    beforeSendMetric: dropAll,
    integrations: withoutBlockedIntegrations,
  };
}

/** `Sentry.init` options for the browser, or null when Sentry is off. */
export function browserSentryOptions(
  settings: PublicObservabilitySettings,
): SentryPolicyOptions | null {
  return sentryPolicy({
    dsn: settings.sentryDsn,
    environment: settings.appEnv,
    release: settings.release,
    tracesSampleRate: settings.tracesSampleRate,
  });
}

/** `Sentry.init` options for the Node.js and Edge runtimes, or null when off. */
export function serverSentryOptions(env: ObservabilityEnv): SentryPolicyOptions | null {
  return sentryPolicy(serverSentrySettings(env));
}

// ── PostHog ─────────────────────────────────────────────────────────────────

/** Properties posthog-js adds that hold no user data. */
const POSTHOG_SAFE_PROPERTIES = new Set([
  "token",
  "distinct_id",
  "$session_id",
  "$window_id",
  "$device_id",
  "$pageview_id",
  "$insert_id",
  "$time",
  "$lib",
  "$lib_version",
  "$os",
  "$os_name",
  "$os_version",
  "$browser",
  "$browser_version",
  "$browser_type",
  "$device",
  "$device_type",
  "$timezone",
  "$timezone_offset",
  "$screen_height",
  "$screen_width",
  "$viewport_height",
  "$viewport_width",
  "$browser_language",
  "$browser_language_prefix",
  "$host",
  "$initial_host",
  "$session_entry_host",
  "$process_person_profile",
  "$is_identified",
  "$configured_session_timeout_ms",
  "$lib_rate_limit_remaining_tokens",
  "$prev_pageview_id",
  "$prev_pageview_duration",
  "app_env",
]);
const POSTHOG_SAFE_PATTERNS = [
  /^\$prev_pageview_(?:last|max)_(?:scroll|content)(?:_percentage)?$/,
  /^\$[a-z_]+_(?:enabled|disabled)_server_side$/,
];
/** URL and path properties, sanitized at every level (incl. `$set`/`$set_once`). */
const POSTHOG_URL_KEY = /(?:^\$?|_)url$/;
const POSTHOG_PATH_KEY = /(?:^\$?|_)pathname$/;
/**
 * Never sent, whatever the prefix (`$initial_`, `$session_entry_`, ...):
 * referrers and referring domains, campaign/click-id parameters, page titles,
 * search terms, the raw user agent and the client IP.
 */
const POSTHOG_DROPPED_KEY =
  /referr|utm_|clid|clkid|[gw]braid|gad_source|mc_[ce]id|igshid|li_fat_id|campaign|title|search|keyword|raw_user_agent|^\$ip$/i;
const ABSOLUTE_URL = /^[a-z][a-z0-9+.-]*:\/\//i;

/** Generic rule: any string that is an absolute URL or a path is sanitized. */
function postHogString(value: string): string {
  if (ABSOLUTE_URL.test(value) || value.startsWith("/")) return sanitizeUrl(value);
  return value.slice(0, 500);
}

function filterPostHogProperties(properties: unknown): Rec | undefined {
  if (!isRecord(properties)) return undefined;
  const out: Rec = {};
  for (const [key, value] of Object.entries(properties)) {
    if (POSTHOG_DROPPED_KEY.test(key)) continue;
    if (POSTHOG_URL_KEY.test(key) || POSTHOG_PATH_KEY.test(key)) {
      if (typeof value !== "string") continue;
      out[key] = POSTHOG_PATH_KEY.test(key) ? sanitizePath(value) : sanitizeUrl(value);
      continue;
    }
    // Unknown keys are dropped (stricter than sanitizing them): portals send
    // nothing but the page view, and posthog-js internals not listed here are
    // not needed by the self-hosted instance.
    const safe =
      POSTHOG_SAFE_PROPERTIES.has(key) || POSTHOG_SAFE_PATTERNS.some((p) => p.test(key));
    if (!safe) continue;
    if (typeof value === "string") out[key] = postHogString(value);
    else if (typeof value === "boolean" || value === null || num(value) !== undefined)
      out[key] = value;
  }
  return out;
}

export interface PostHogEventFilterOptions {
  /** Event names that may leave the browser; default `["$pageview"]`. */
  allowedEvents?: readonly string[];
}

/**
 * `before_send`: only allowlisted events, rebuilt with allowlisted properties
 * and sanitized URLs/paths in `properties`, `$set` and `$set_once`.
 */
export function filterPostHogEvent<T extends object>(
  event: T | null,
  options: PostHogEventFilterOptions = {},
): T | null {
  try {
    if (!event) return null;
    const source = event as Rec;
    const allowed = options.allowedEvents ?? ["$pageview"];
    if (typeof source.event !== "string" || !allowed.includes(source.event)) return null;
    return compact({
      uuid: str(source.uuid),
      event: source.event,
      timestamp: source.timestamp,
      properties: filterPostHogProperties(source.properties) ?? {},
      $set: filterPostHogProperties(source.$set),
      $set_once: filterPostHogProperties(source.$set_once),
    }) as T;
  } catch {
    return null;
  }
}

export interface PostHogPolicyOptions {
  api_host: string;
  persistence: "memory";
  person_profiles: "never";
  autocapture: false;
  capture_pageview: false;
  capture_pageleave: false;
  capture_performance: false;
  capture_heatmaps: false;
  capture_dead_clicks: false;
  capture_exceptions: false;
  rageclick: false;
  capture_webmcp: false;
  opt_in_site_apps: false;
  disable_scroll_properties: true;
  disable_session_recording: true;
  disable_surveys: true;
  disable_surveys_automatic_display: true;
  disable_product_tours: true;
  disable_conversations: true;
  disable_web_experiments: true;
  disable_external_dependency_loading: true;
  advanced_disable_flags: true;
  advanced_disable_decide: true;
  advanced_disable_feature_flags: true;
  advanced_disable_feature_flags_on_first_load: true;
  advanced_disable_toolbar_metrics: true;
  save_referrer: false;
  save_campaign_params: false;
  mask_personal_data_properties: true;
  disable_capture_url_hashes: true;
  mask_all_text: true;
  mask_all_element_attributes: true;
  respect_dnt: true;
  internal_or_test_user_hostname: null;
  before_send: <T extends object>(event: T | null) => T | null;
}

/**
 * posthog-js options: manual pageviews only, no autocapture/recordings/
 * surveys/heatmaps/exceptions/web vitals, no `/flags` or remote-config
 * request, no external scripts (so no `script-src` origin), no referrer or
 * campaign capture.
 *
 * Identity isolation on shared ward/pharmacy browsers:
 * - `persistence: "memory"`: the anonymous id, device id and session live only
 *   in the page's memory. Nothing is written to cookies, localStorage or
 *   sessionStorage, so a reload, a new tab or the next staff member never
 *   inherits an earlier id. (sessionStorage + reset would survive a reload in
 *   the same tab and still link two people if one forgot to sign out.)
 * - Portals never call `identify` and `person_profiles: "never"` makes
 *   posthog-js refuse to create person profiles at all.
 * - `createPageviewAnalytics().reset()` runs `posthog.reset(true)` on sign-out
 *   and whenever the signed-in session changes, so an in-app account switch
 *   starts a new distinct id, device id and session.
 * Client IPs are not sent by the SDK; the self-hosted project must also have
 * "Discard client IP data" enabled (server-side setting).
 */
export function posthogOptions(
  settings: PublicObservabilitySettings,
  filter: PostHogEventFilterOptions = {},
): PostHogPolicyOptions | null {
  if (!settings.posthogKey || !settings.posthogHost) return null;
  return {
    api_host: settings.posthogHost,
    persistence: "memory",
    person_profiles: "never",
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    capture_performance: false,
    capture_heatmaps: false,
    capture_dead_clicks: false,
    capture_exceptions: false,
    rageclick: false,
    capture_webmcp: false,
    opt_in_site_apps: false,
    disable_scroll_properties: true,
    disable_session_recording: true,
    disable_surveys: true,
    disable_surveys_automatic_display: true,
    disable_product_tours: true,
    disable_conversations: true,
    disable_web_experiments: true,
    disable_external_dependency_loading: true,
    advanced_disable_flags: true,
    advanced_disable_decide: true,
    advanced_disable_feature_flags: true,
    advanced_disable_feature_flags_on_first_load: true,
    advanced_disable_toolbar_metrics: true,
    save_referrer: false,
    save_campaign_params: false,
    mask_personal_data_properties: true,
    disable_capture_url_hashes: true,
    mask_all_text: true,
    mask_all_element_attributes: true,
    respect_dnt: true,
    internal_or_test_user_hostname: null,
    before_send: (event) => filterPostHogEvent(event, filter),
  };
}

// ── browser lifecycle ───────────────────────────────────────────────────────

interface ReadyDocumentLike extends DocumentLike {
  readyState: string;
  addEventListener(type: "DOMContentLoaded", listener: () => void, options?: { once?: boolean }): void;
}

/**
 * Runs `start` once the settings meta tag can be read: immediately when it is
 * already parsed (the usual case — it is in the first `<head>` chunk), else on
 * `DOMContentLoaded`, so an early-executing script never initialises an SDK
 * from missing settings.
 */
export function whenPublicSettingsReady(
  doc: ReadyDocumentLike | null | undefined,
  start: (settings: PublicObservabilitySettings) => void,
): void {
  if (!doc) return;
  const found = doc.querySelector(`meta[name="${OBSERVABILITY_META_NAME}"]`);
  if (found || doc.readyState !== "loading") start(readPublicSettings(doc));
  else doc.addEventListener("DOMContentLoaded", () => start(readPublicSettings(doc)), { once: true });
}

/** The parts of a posthog-js instance the portals use (structural). */
export interface PostHogClientLike {
  init(token: string, config: PostHogPolicyOptions): unknown;
  capture(event: string, properties?: Record<string, unknown> | null): unknown;
  register(properties: Record<string, unknown>): void;
  reset(resetDeviceId?: boolean): void;
}

export interface PageviewAnalytics {
  /** Initialises PostHog once settings allow it; false while it is off. */
  start(): boolean;
  /** Sends one sanitized `$pageview` for the current location. */
  pageview(): void;
  /** Sign-out: new anonymous distinct id, device id and session. */
  reset(): void;
  /**
   * Call with the signed-in session key (or null) whenever auth state
   * settles; resets analytics when it differs from the previous known key.
   * The key is compared in memory only and never sent.
   */
  sessionChanged(key: string | null): void;
}

/**
 * Page-view analytics glue shared by the portals. Nothing is initialised or
 * captured until the request-time settings name our PostHog host and key; the
 * first event a page sends is the sanitized `$pageview`.
 */
export function createPageviewAnalytics(
  sdk: PostHogClientLike,
  readSettings: () => PublicObservabilitySettings,
  currentUrl: () => string,
): PageviewAnalytics {
  let started = false;
  let appEnv: string | undefined;
  let session: string | null | undefined;
  const register = () => {
    if (appEnv) sdk.register({ app_env: appEnv });
  };
  const analytics: PageviewAnalytics = {
    start() {
      if (started) return true;
      const settings = readSettings();
      const options = posthogOptions(settings);
      if (!options || !settings.posthogKey) return false;
      sdk.init(settings.posthogKey, options);
      started = true;
      appEnv = settings.appEnv;
      register();
      return true;
    },
    pageview() {
      if (analytics.start()) sdk.capture("$pageview", { $current_url: sanitizeUrl(currentUrl()) });
    },
    reset() {
      // Already reset for this signed-out state (e.g. the auth store cleared
      // the identity just before the sign-out handler's own call).
      if (session === null) return;
      session = null;
      if (!started) return;
      sdk.reset(true);
      register();
    },
    sessionChanged(key) {
      const previous = session;
      session = key;
      if (previous !== undefined && previous !== key && started) {
        sdk.reset(true);
        register();
      }
    },
  };
  return analytics;
}
