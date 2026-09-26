import { afterEach, describe, expect, it, vi } from "vitest";
import { createResponseError, HttpError } from "../src/errors.js";
import {
  createHandoffUpstream,
  createReturnValidator,
  parseHandoffCode,
  parseHandoffDetails,
} from "../src/handoff.js";
import { assertEnv, createApiFetch, validateEnv } from "../src/runtime.js";
import {
  contentSecurityPolicy,
  cspNonce,
  googleIdentityCsp,
  staticSecurityHeaders,
} from "../src/security-headers.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("responseError", () => {
  const hms = createResponseError({
    unavailable: "The hospital service is temporarily unavailable. Please try again.",
    unavailableStatus: 503,
    unauthorized: "Your session has expired. Sign in again.",
  });
  const partner = createResponseError({
    unavailable: "The service is unavailable. Please try again.",
    errorField: true,
  });
  it("collapses 5xx to 503 for hms/pms and passes it through for partner/admin", async () => {
    const response = () => new Response("bad gateway", { status: 502 });
    expect(await hms(response())).toMatchObject({ status: 503 });
    expect(await partner(response())).toMatchObject({ status: 502 });
  });
  it("maps 401 without reading the body when configured", async () => {
    const response = Response.json({ detail: "token expired" }, { status: 401 });
    expect(await hms(response)).toMatchObject({
      status: 401,
      message: "Your session has expired. Sign in again.",
    });
  });
  it("reads detail strings, validation arrays and error fields", async () => {
    expect(await partner(Response.json({ detail: "Nope" }, { status: 400 }))).toMatchObject({ message: "Nope" });
    expect(await partner(Response.json({ error: "Bad" }, { status: 400 }))).toMatchObject({ message: "Bad" });
    expect(await hms(Response.json({ error: "Bad" }, { status: 400 }))).toMatchObject({
      message: "The request could not be completed.",
    });
    expect(
      await partner(
        Response.json({ detail: [{ msg: "email required" }, {}] }, { status: 422 }),
      ),
    ).toMatchObject({ message: "email required Check the form fields." });
    expect(await partner(new Response("plain", { status: 404 }))).toMatchObject({ status: 404 });
  });
});

describe("apiFetch", () => {
  const apiFetch = createApiFetch({
    baseUrl: () => process.env.TEST_API_URL,
    notConfigured: "The hospital service is not configured.",
    timeoutMs: (path) => (path.startsWith("/v1/onboarding/") ? 75000 : 10000),
  });
  it.each([
    undefined,
    "",
    "ftp://api.example",
    "http://user:pw@api.example",
    "http://api.example/base",
    "http://api.example/?x=1",
    "http://api.example/#frag",
  ])("rejects an unsafe base URL: %s", async (url) => {
    vi.stubEnv("TEST_API_URL", url as string);
    await expect(apiFetch("/v1/me")).rejects.toMatchObject({ status: 503 });
  });
  it.each(["/me", "/v1/../admin", "v1/me"])("rejects a path outside /v1/: %s", async (path) => {
    vi.stubEnv("TEST_API_URL", "http://api.example");
    await expect(apiFetch(path)).rejects.toMatchObject({ status: 503 });
  });
  it("forwards to the upstream without caching or following redirects", async () => {
    vi.stubEnv("TEST_API_URL", "http://api.example");
    const fetchMock = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await apiFetch("/v1/onboarding/x", { method: "POST" });
    expect(response.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe("http://api.example/v1/onboarding/x");
    expect(init).toMatchObject({ cache: "no-store", redirect: "error", method: "POST" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
  it("maps transport failures to a 503 HttpError", async () => {
    vi.stubEnv("TEST_API_URL", "http://api.example");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    await expect(apiFetch("/v1/me")).rejects.toMatchObject({ status: 503 });
  });
});

describe("environment validation", () => {
  const rules = [
    { name: "X_ORIGIN", kind: "url" as const },
    { name: "X_API_URL", kind: "url" as const },
    { name: "X_REDIS_URL", kind: "redis" as const },
    { name: "X_SECRET", kind: "secret" as const, required: false },
  ];
  it("lists every problem", () => {
    expect(
      validateEnv(rules, {
        X_ORIGIN: "not a url",
        X_API_URL: "http://api/with/path",
        X_REDIS_URL: "http://not-redis",
        X_SECRET: "short",
      }),
    ).toEqual([
      "X_ORIGIN is not a valid URL",
      "X_API_URL must be an origin only (no path or credentials)",
      "X_REDIS_URL must use redis or rediss",
      "X_SECRET must be at least 32 characters",
    ]);
    expect(validateEnv(rules, {})).toEqual([
      "X_ORIGIN is not set",
      "X_API_URL is not set",
      "X_REDIS_URL is not set",
    ]);
  });
  it("passes a complete configuration and throws a readable summary otherwise", () => {
    const env = {
      X_ORIGIN: "https://portal.example",
      X_API_URL: "http://api:8000",
      X_REDIS_URL: "redis://redis:6379",
      X_SECRET: "s".repeat(32),
    };
    expect(validateEnv(rules, env)).toEqual([]);
    expect(() => assertEnv("hms_web", rules, env)).not.toThrow();
    expect(() => assertEnv("hms_web", rules, { ...env, X_REDIS_URL: "" })).toThrow(
      /hms_web: invalid server configuration:\n {2}- X_REDIS_URL is not set/,
    );
  });
  it("supports custom checks such as HTTPS in production", () => {
    expect(
      validateEnv(
        [
          {
            name: "X_ORIGIN",
            kind: "url",
            check: (v) => (v.startsWith("https://") ? null : "must use https in production"),
          },
        ],
        { X_ORIGIN: "http://portal.example" },
      ),
    ).toEqual(["X_ORIGIN must use https in production"]);
  });
});

describe("handoff helpers", () => {
  const validReturn = createReturnValidator({
    allowed: () => process.env.TEST_RETURN_URIS,
    native: "medapp://hospital-workspaces",
    path: "/hospital-workspaces",
  });
  const state = "handoff_state=" + "s".repeat(40);
  it("accepts the native link and allowlisted HTTPS/local web links only", () => {
    vi.stubEnv("TEST_RETURN_URIS", "");
    expect(validReturn(`medapp://hospital-workspaces?${state}`)).toBe(true);
    expect(validReturn(`https://app.example/hospital-workspaces?${state}`)).toBe(false);
    vi.stubEnv(
      "TEST_RETURN_URIS",
      "medapp://hospital-workspaces, https://app.example/hospital-workspaces,http://localhost:8081/hospital-workspaces,http://evil.example/hospital-workspaces",
    );
    expect(validReturn(`https://app.example/hospital-workspaces?${state}`)).toBe(true);
    expect(validReturn(`http://localhost:8081/hospital-workspaces?${state}`)).toBe(true);
    expect(validReturn(`http://evil.example/hospital-workspaces?${state}`)).toBe(false);
    expect(validReturn(`https://app.example/other?${state}`)).toBe(false);
  });
  it.each([
    "medapp://hospital-workspaces",
    "medapp://hospital-workspaces?handoff_state=short",
    "medapp://hospital-workspaces?handoff_state=" + "s".repeat(40) + "&extra=1",
    "medapp://hospital-workspaces?handoff_state=" + "s".repeat(40) + "#frag",
    "medapp://user:pw@hospital-workspaces?handoff_state=" + "s".repeat(40),
    42,
    "x".repeat(701),
  ])("rejects malformed return URLs: %s", (value) => {
    vi.stubEnv("TEST_RETURN_URIS", "");
    expect(validReturn(value)).toBe(false);
  });
  it("validates codes and inspection details", () => {
    expect(parseHandoffCode("a".repeat(40), "Open a new link.")).toBe("a".repeat(40));
    expect(() => parseHandoffCode("a".repeat(10), "Open a new link.")).toThrow(
      expect.objectContaining({ status: 400, message: "Open a new link." }),
    );
    expect(() => parseHandoffCode(undefined, "x")).toThrow(HttpError);
    const details = {
      user_id: "11111111-1111-4111-8111-111111111111",
      name: "Ada",
      email: "ada@example.com",
      pharmacy_id: "p",
    };
    expect(parseHandoffDetails(details)).toEqual(details);
    expect(() => parseHandoffDetails({ ...details, user_id: "nope" })).toThrow(
      expect.objectContaining({ status: 502 }),
    );
    expect(() => parseHandoffDetails(null)).toThrow(HttpError);
  });
  it("calls the identity service with the secret and device id", async () => {
    const api = vi.fn(async () => Response.json({ user_id: "u" }));
    let secret: string | undefined = "s".repeat(32);
    const upstream = createHandoffUpstream({
      api,
      responseError: createResponseError({ unavailable: "down" }),
      secret: () => secret,
      secretHeader: "X-Hms-Handoff-Secret",
      pathPrefix: "/v1/auth/hospital-handoffs",
      notConfigured: "not configured",
      extraHeaders: () => ({ "X-Pms-Deployment-Key": "dk" }),
    });
    expect(await upstream("redeem", "c".repeat(40), "d".repeat(64))).toEqual({ user_id: "u" });
    const [path, init] = api.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe("/v1/auth/hospital-handoffs/redeem");
    const headers = new Headers(init.headers);
    expect(headers.get("X-Hms-Handoff-Secret")).toBe(secret);
    expect(headers.get("X-Pms-Deployment-Key")).toBe("dk");
    expect(headers.get("X-Device-Id")).toBe("d".repeat(64));
    expect(JSON.parse(String(init.body))).toEqual({ code: "c".repeat(40) });
    await upstream("inspect", "c".repeat(40));
    expect(new Headers((api.mock.calls[1] as unknown as [string, RequestInit])[1].headers).has("X-Device-Id")).toBe(false);
    api.mockResolvedValueOnce(Response.json({ detail: "expired" }, { status: 410 }));
    await expect(upstream("inspect", "c".repeat(40))).rejects.toMatchObject({ status: 410 });
    secret = "short";
    await expect(upstream("inspect", "c".repeat(40))).rejects.toMatchObject({
      status: 503,
      message: "not configured",
    });
  });
});

describe("security headers", () => {
  it("adds HSTS only in production", () => {
    const keys = (production: boolean) =>
      staticSecurityHeaders({ production }).map((h) => h.key);
    expect(keys(false)).toEqual([
      "X-Content-Type-Options",
      "X-Frame-Options",
      "Referrer-Policy",
      "Permissions-Policy",
    ]);
    expect(keys(true)).toContain("Strict-Transport-Security");
  });
  it("builds a nonce-based CSP with 'self' defaults and optional Google origins", () => {
    const nonce = cspNonce();
    expect(nonce).toMatch(/^[A-Za-z0-9+/]+=*$/);
    const csp = contentSecurityPolicy({ nonce, production: true });
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain(`script-src 'self' 'nonce-${nonce}'`);
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("upgrade-insecure-requests");
    const dev = contentSecurityPolicy({ nonce, production: false });
    expect(dev).toContain("'unsafe-eval'");
    expect(dev).not.toContain("upgrade-insecure-requests");
    const admin = contentSecurityPolicy({ nonce, production: true, ...googleIdentityCsp });
    expect(admin).toContain("script-src 'self' 'nonce-" + nonce + "' https://accounts.google.com/gsi/client");
    expect(admin).toContain("frame-src https://accounts.google.com/gsi/");
    expect(admin).toContain("connect-src 'self' https://accounts.google.com/gsi/");
  });
});
