import { describe, expect, it, vi } from "vitest";
import { createResponseError, HttpError } from "../src/errors.js";
import { LockedSessionEngine } from "../src/locked-session.js";
import { MemoryCasStore } from "../src/memory-store.js";
import { parseTokens } from "../src/session-manager.js";
import type { LockedSessionRecord, Tokens } from "../src/session-types.js";

interface Record_ extends LockedSessionRecord {
  tokens: Tokens;
  deviceId: string;
  accessExpiresAt: number;
  label: string;
}
const tokens: Tokens = {
  access_token: "platform-access-before",
  refresh_token: "platform-refresh-before",
  expires_in: 900,
};
const nextTokens: Tokens = {
  access_token: "platform-access-after",
  refresh_token: "platform-refresh-after",
  expires_in: 900,
};
const messages = {
  expired: "Your session has expired. Sign in again.",
  scopeChanged: "Your hospital or signed-in account changed. Reload to continue.",
  commitConflict: "Your session changed. Reload before continuing.",
  logoutConflict: "Your session changed. Reload to continue.",
  busy: "Your session is busy. Please try again.",
  renewFailed: "Your session could not be renewed. Sign in again.",
};

/** Minimal domain manager exposing the protected engine steps. */
class Manager extends LockedSessionEngine<Record_> {
  async create(id: string, label: string, now: number) {
    await this.store.create(id, {
      tokens,
      deviceId: "d".repeat(64),
      accessExpiresAt: now + 900000,
      scope: "scope-1",
      revision: 0,
      expiresAt: now + 8 * 3600000,
      label,
    });
  }
  relabel(id: string, scope: string | undefined, label: string) {
    return this.locked(id, scope, async (session, owner) => {
      const current = await this.rotatePlatform(id, owner, session);
      return this.save(id, owner, current, { ...current, label });
    });
  }
  refreshNow(id: string) {
    return this.locked(id, undefined, (session, owner) =>
      this.rotatePlatform(id, owner, session),
    );
  }
}

function fixture(refresh?: () => Promise<Response>) {
  let now = 100000;
  const store = new MemoryCasStore<Record_>();
  const api = vi.fn(async (path: string, _init?: RequestInit) => {
    if (path === "/v1/auth/refresh")
      return refresh ? refresh() : Response.json(nextTokens);
    if (path === "/v1/auth/logout") return new Response(null, { status: 204 });
    return Response.json({ ok: true });
  });
  const manager = new Manager(
    store,
    {
      platformApi: api,
      platformOf: (s) => s,
      withPlatform: (s, t, accessExpiresAt) => ({ ...s, tokens: t, accessExpiresAt }),
      parseTokens,
      responseError: createResponseError({
        unavailable: "unavailable",
        unavailableStatus: 503,
        unauthorized: "expired",
      }),
      messages,
    },
    () => now,
    () => new Promise((resolve) => setTimeout(resolve, 0)),
  );
  return {
    store,
    api,
    manager,
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe("CAS/lease engine", () => {
  it("commits under a lease with an incremented revision", async () => {
    const f = fixture();
    await f.manager.create("s1", "before", f.now());
    const saved = await f.manager.relabel("s1", "scope-1", "after");
    expect(saved.revision).toBe(1);
    expect((await f.store.get("s1"))?.label).toBe("after");
    expect(f.store.locks.size).toBe(0);
  });
  it("rejects a stale tab scope before doing any work", async () => {
    const f = fixture();
    await f.manager.create("s1", "before", f.now());
    await expect(f.manager.relabel("s1", "old-scope", "x")).rejects.toMatchObject({
      status: 409,
      code: "session_changed",
      message: messages.scopeChanged,
    });
    expect((await f.store.get("s1"))?.label).toBe("before");
  });
  it("waits for a held lease and reports busy after the retry budget", async () => {
    const f = fixture();
    await f.manager.create("s1", "before", f.now());
    await f.store.lock("s1", "someone-else");
    const pending = f.manager.relabel("s1", "scope-1", "after");
    await new Promise((resolve) => setTimeout(resolve, 5));
    await f.store.unlock("s1", "someone-else");
    expect((await pending).label).toBe("after");
    await f.store.lock("s1", "forever");
    await expect(f.manager.relabel("s1", "scope-1", "z")).rejects.toMatchObject({
      status: 503,
      message: messages.busy,
    });
  });
  it("rotates provider tokens once inside the refresh window and persists them first", async () => {
    const f = fixture();
    await f.manager.create("s1", "before", f.now());
    f.advance(880000);
    const results = await Promise.all([
      f.manager.refreshNow("s1"),
      f.manager.refreshNow("s1"),
      f.manager.refreshNow("s1"),
    ]);
    expect(results.every((r) => r.tokens.access_token === nextTokens.access_token)).toBe(true);
    expect(f.api.mock.calls.filter(([p]) => p === "/v1/auth/refresh")).toHaveLength(1);
    expect(
      new Headers(f.api.mock.calls[0][1]?.headers).get("X-Device-Id"),
    ).toBe("d".repeat(64));
  });
  it("removes the session and revokes the refresh token when rotation fails", async () => {
    const f = fixture(async () => Response.json({ detail: "no" }, { status: 401 }));
    await f.manager.create("s1", "before", f.now());
    f.advance(880000);
    await expect(f.manager.refreshNow("s1")).rejects.toMatchObject({
      status: 401,
      message: messages.renewFailed,
    });
    expect(await f.store.get("s1")).toBeNull();
    const logout = f.api.mock.calls.find(([p]) => p === "/v1/auth/logout");
    expect(String(logout?.[1]?.body)).toContain(tokens.refresh_token);
  });
  it("revokes the newly issued token when the rotated record cannot be committed", async () => {
    const f = fixture();
    await f.manager.create("s1", "before", f.now());
    f.advance(880000);
    const commit = f.store.commit.bind(f.store);
    f.store.commit = async () => false;
    await expect(f.manager.refreshNow("s1")).rejects.toMatchObject({ status: 401 });
    f.store.commit = commit;
    const logout = f.api.mock.calls.find(([p]) => p === "/v1/auth/logout");
    expect(String(logout?.[1]?.body)).toContain(nextTokens.refresh_token);
  });
  it("logout checks the scope, deletes first, then revokes", async () => {
    const f = fixture();
    await f.manager.create("s1", "before", f.now());
    await expect(f.manager.logout("s1", "other")).rejects.toMatchObject({
      status: 409,
      code: "session_changed",
    });
    await f.manager.logout("s1", "scope-1");
    expect(await f.store.get("s1")).toBeNull();
    expect(f.api.mock.calls.at(-1)?.[0]).toBe("/v1/auth/logout");
    await expect(f.manager.logout("s1")).resolves.toBeUndefined();
  });
  it("treats an expired record as signed out", async () => {
    const f = fixture();
    await f.manager.create("s1", "before", f.now());
    f.advance(9 * 3600000);
    await expect(f.manager.get("s1")).rejects.toMatchObject({
      status: 401,
      message: messages.expired,
    });
    expect(HttpError.name).toBe("HttpError");
  });
});
