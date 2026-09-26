import { afterEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "../src/errors.js";
import {
  boundedBody,
  createHttp,
  privateJson,
  readCookie,
  setCookie,
  smallJson,
} from "../src/http.js";

afterEach(() => vi.unstubAllEnvs());

const partner = createHttp({
  cookie: { name: "medapp_partner", maxAge: 30 * 86400 },
  origin: () => process.env.PARTNER_ORIGIN,
  onUnauthorized: "clear",
  messages: {
    originUnavailable: "The application service is temporarily unavailable.",
    originForbidden: "This request must come from the partner application.",
  },
});
const admin = createHttp({
  cookie: { name: "medapp_admin", maxAge: 8 * 3600 },
  origin: () => process.env.ADMIN_ORIGIN,
  onUnauthorized: "keep",
  messages: {
    originUnavailable: "unavailable",
    originForbidden: "This request must come from the admin console.",
  },
});

describe("cookies", () => {
  it("uses HTTP-only, strict __Host- cookies in production without tokens", () => {
    vi.stubEnv("NODE_ENV", "production");
    const cookie = partner
      .setSession(privateJson({ ok: true }), "a".repeat(64))
      .headers.get("set-cookie")!;
    expect(cookie).toContain("__Host-medapp_partner=");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=strict");
    expect(cookie).toContain("Max-Age=2592000");
    expect(cookie).toContain("Path=/");
  });
  it("drops the prefix and Secure outside production", () => {
    vi.stubEnv("NODE_ENV", "test");
    const cookie = admin
      .setSession(privateJson({}), "b".repeat(64))
      .headers.get("set-cookie")!;
    expect(cookie.startsWith("medapp_admin=")).toBe(true);
    expect(cookie).not.toContain("Secure");
    expect(cookie).toContain("Max-Age=28800");
  });
  it("reads the session id from the cookie header and rejects malformed ids", () => {
    vi.stubEnv("NODE_ENV", "test");
    const good = new Request("http://localhost", {
      headers: { cookie: `other=1; medapp_admin=${"c".repeat(64)}; x=y` },
    });
    expect(admin.sessionId(good)).toBe("c".repeat(64));
    for (const value of ["short", "Z".repeat(64), ""]) {
      const bad = new Request("http://localhost", {
        headers: { cookie: `medapp_admin=${value}` },
      });
      expect(() => admin.sessionId(bad)).toThrow(HttpError);
    }
    expect(() => admin.sessionId(new Request("http://localhost"))).toThrow(
      /Sign in/,
    );
    expect(readCookie(good, "x")).toBe("y");
    expect(readCookie(good, "missing")).toBeUndefined();
  });
  it("clearSession expires the cookie", () => {
    const cookie = partner
      .clearSession(privateJson({}))
      .headers.get("set-cookie")!;
    expect(cookie).toContain("Max-Age=0");
  });
  it("setCookie appends rather than replaces", () => {
    const response = setCookie(privateJson({}), "a", "1", { maxAge: 10 });
    setCookie(response, "b", "2", { maxAge: 20 });
    expect(response.headers.getSetCookie()).toHaveLength(2);
  });
});

describe("origin and scope checks", () => {
  it("requires a configured origin", () => {
    vi.stubEnv("PARTNER_ORIGIN", "");
    expect(() => partner.originCheck(new Request("http://localhost"))).toThrow(
      expect.objectContaining({ status: 503 }),
    );
  });
  it("rejects a foreign origin and cross-site fetches", () => {
    vi.stubEnv("PARTNER_ORIGIN", "https://partner.example");
    expect(() =>
      partner.originCheck(
        new Request("http://localhost", {
          headers: { Origin: "https://attacker.example" },
        }),
      ),
    ).toThrow(expect.objectContaining({ status: 403 }));
    expect(() =>
      partner.originCheck(
        new Request("http://localhost", {
          headers: {
            Origin: "https://partner.example",
            "sec-fetch-site": "cross-site",
          },
        }),
      ),
    ).toThrow(expect.objectContaining({ status: 403 }));
    expect(() =>
      partner.originCheck(
        new Request("http://localhost", {
          headers: { Origin: "https://partner.example", "sec-fetch-site": "same-origin" },
        }),
      ),
    ).not.toThrow();
  });
  it("rejects a stale account scope with session_changed", () => {
    const request = new Request("http://localhost", {
      headers: { "x-session-scope": "previous" },
    });
    expect(() => partner.scopeCheck(request, "current")).toThrow(
      expect.objectContaining({ status: 409, code: "session_changed" }),
    );
    expect(() => partner.scopeCheck(request, "previous")).not.toThrow();
  });
});

describe("error responses", () => {
  it("clears the cookie on 401 only for portals configured to", async () => {
    const error = new HttpError(401, "Sign in again.");
    const cleared = partner.errorResponse(error);
    expect(cleared.status).toBe(401);
    expect(cleared.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(await cleared.json()).toEqual({ detail: "Sign in again." });
    const kept = admin.errorResponse(error);
    expect(kept.headers.get("set-cookie")).toBeNull();
    expect(kept.headers.get("cache-control")).toContain("no-store");
  });
  it("hides unexpected failures behind a generic 503", async () => {
    const response = admin.errorResponse(new Error("ECONNRESET redis://user:pw@host"));
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain("redis://");
  });
  it("forwards the error code", async () => {
    const response = admin.errorResponse(
      new HttpError(409, "Choose a workspace.", "workspace_required"),
    );
    expect(await response.json()).toMatchObject({ code: "workspace_required" });
  });
});

describe("bounded bodies", () => {
  it("rejects a declared oversized length before reading", async () => {
    const request = new Request("http://localhost", {
      method: "POST",
      headers: { "content-length": "99999" },
      body: "x",
    });
    await expect(boundedBody(request, 10)).rejects.toMatchObject({ status: 413 });
  });
  it("bounds chunked data without a Content-Length header", async () => {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(3));
        controller.enqueue(new Uint8Array(3));
        controller.close();
      },
    });
    const request = new Request("http://localhost", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as RequestInit);
    await expect(boundedBody(request, 5)).rejects.toMatchObject({ status: 413 });
  });
  it("returns the concatenated body when within bounds", async () => {
    const request = new Request("http://localhost", { method: "POST", body: "hello" });
    expect(new TextDecoder().decode(await boundedBody(request, 10))).toBe("hello");
    expect(await boundedBody(new Request("http://localhost"), 10)).toHaveLength(0);
  });
  it("smallJson accepts only small JSON objects", async () => {
    const ok = new Request("http://localhost", {
      method: "POST",
      body: JSON.stringify({ code: "abc" }),
    });
    expect(await smallJson(ok)).toEqual({ code: "abc" });
    for (const body of ["[1]", "null", "not json", '"str"']) {
      const bad = new Request("http://localhost", { method: "POST", body });
      await expect(smallJson(bad)).rejects.toMatchObject({ status: 400 });
    }
    const large = new Request("http://localhost", {
      method: "POST",
      body: JSON.stringify({ x: "y".repeat(20000) }),
    });
    await expect(smallJson(large)).rejects.toMatchObject({ status: 413 });
  });
});
