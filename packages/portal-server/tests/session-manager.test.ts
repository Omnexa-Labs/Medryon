import { describe, expect, it, vi } from "vitest";
import { HttpError } from "../src/errors.js";
import { MemoryRefreshStore } from "../src/memory-store.js";
import {
  RefreshSessionManager,
  createUserParser,
  parseTokens,
  type RefreshSessionOptions,
} from "../src/session-manager.js";
import type { BaseWebUser, RefreshSessionRecord, Tokens } from "../src/session-types.js";

type User = BaseWebUser & { phone: string | null };
const user = {
  id: "11111111-1111-4111-8111-111111111111",
  first_name: "Test",
  last_name: "Applicant",
  email: "applicant@example.com",
  role: "platform_admin",
  phone: null,
  is_active: true,
};
const tokens: Tokens = {
  access_token: "test-access-before",
  refresh_token: "test-refresh-before",
  expires_in: 900,
};
const nextTokens: Tokens = {
  access_token: "test-access-after",
  refresh_token: "test-refresh-after",
  expires_in: 900,
};
const parseUser = createUserParser<User>({
  inactive: { status: 403, message: "This account is inactive." },
  phone: true,
});
/** partner_web: 30-day sessions, no device binding, identity errors propagate. */
const partnerOptions: RefreshSessionOptions<User> = {
  sessionTtlMs: 30 * 86400000,
  parseUser,
  identity: { returnAvailable: true },
};
/** admin_web: 8-hour sessions, device binding, Workspace authorisation on every identity read. */
const adminOptions: RefreshSessionOptions<User> = {
  sessionTtlMs: 8 * 3600000,
  parseUser,
  deviceId: true,
  restartMessage: "Restart administrator sign-in.",
  identity: {
    matchEmail: true,
    failureMessage: "Administrator access changed. Sign in again.",
  },
  authorize: async (account, accessToken, api) => {
    if (!["admin", "platform_admin"].includes(account.role))
      throw new HttpError(403, "Administrator access is required.");
    const [configuration, connections] = await Promise.all([
      api("/v1/auth/admin-sso/config"),
      api("/v1/me/providers", {
        headers: { Authorization: `Bearer ${accessToken}` },
      }),
    ]);
    const config = await configuration.json();
    const linked = await connections.json();
    if (
      config.enabled !== true ||
      !config.hosted_domains.includes(account.email.split("@")[1]) ||
      !linked.items.some((item: { provider?: string }) => item.provider === "google")
    )
      throw new HttpError(403, "Google Workspace administrator access is required.");
  },
};
const device = "d".repeat(64);

function fixture(
  options: RefreshSessionOptions<User>,
  refresh?: () => Promise<Response>,
) {
  let now = 100000;
  const store = new MemoryRefreshStore<RefreshSessionRecord<User>>();
  const api = vi.fn(async (path: string, _init?: RequestInit) => {
    if (path === "/v1/me") return Response.json(user);
    if (path === "/v1/auth/logout") return new Response(null, { status: 204 });
    if (path === "/v1/auth/refresh")
      return refresh ? refresh() : Response.json(nextTokens);
    if (path === "/v1/auth/admin-sso/config")
      return Response.json({ enabled: true, hosted_domains: ["example.com"] });
    if (path === "/v1/me/providers")
      return Response.json({ items: [{ provider: "google" }] });
    return Response.json({ ok: true });
  });
  return {
    store,
    api,
    manager: new RefreshSessionManager<User>(
      store,
      api,
      options,
      () => now,
      () => new Promise((resolve) => setTimeout(resolve, 0)),
    ),
    expire: () => {
      now += 900000;
    },
  };
}

describe("refresh engine (partner semantics)", () => {
  it("returns public identity without authentication tokens", async () => {
    const f = fixture(partnerOptions);
    const login = await f.manager.begin(tokens);
    expect(login.id).toMatch(/^[a-f0-9]{64}$/);
    expect(login.session.expiresAt - 100000).toBe(30 * 86400000);
    const identity = await f.manager.identity(login.id);
    expect(identity.user.id).toBe(user.id);
    expect(identity.scope).toMatch(/^[a-f0-9]{32}$/);
    expect(identity.returnAvailable).toBe(false);
    expect(JSON.stringify(identity)).not.toContain(tokens.access_token);
    expect(JSON.stringify(identity)).not.toContain(tokens.refresh_token);
  });
  it("reports a return link when the session came from the mobile app", async () => {
    const f = fixture(partnerOptions);
    const { id } = await f.manager.begin(tokens, {
      returnUrl: "medapp://onboarding-status?handoff_state=" + "s".repeat(32),
    });
    expect((await f.manager.identity(id)).returnAvailable).toBe(true);
  });
  it("rotates only once when requests renew concurrently", async () => {
    const f = fixture(partnerOptions);
    const { id } = await f.manager.begin(tokens);
    f.expire();
    const sessions = await Promise.all(
      Array.from({ length: 6 }, () => f.manager.get(id)),
    );
    expect(
      sessions.every((s) => s.tokens.access_token === nextTokens.access_token),
    ).toBe(true);
    expect(
      f.api.mock.calls.filter(([path]) => path === "/v1/auth/refresh"),
    ).toHaveLength(1);
  });
  it("cannot resurrect a session signed out while refresh is in flight", async () => {
    let finish!: (response: Response) => void;
    const f = fixture(
      partnerOptions,
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const { id } = await f.manager.begin(tokens);
    f.expire();
    const pending = f.manager.get(id);
    const rejected = expect(pending).rejects.toMatchObject({ status: 401 });
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    await f.manager.logout(id);
    finish(Response.json(nextTokens));
    await rejected;
    expect(await f.store.get(id)).toBeNull();
    expect(
      f.api.mock.calls.some(
        ([path, init]) =>
          path.endsWith("/logout") &&
          String(init?.body).includes(nextTokens.refresh_token),
      ),
    ).toBe(true);
  });
  it("revokes uncertain refresh tokens instead of retrying rotation", async () => {
    const f = fixture(partnerOptions, async () => {
      throw new Error("connection closed after commit");
    });
    const { id } = await f.manager.begin(tokens);
    f.expire();
    await expect(f.manager.get(id)).rejects.toMatchObject({ status: 401 });
    await expect(f.manager.get(id)).rejects.toMatchObject({ status: 401 });
    expect(
      f.api.mock.calls.filter(([path]) => path.endsWith("/refresh")),
    ).toHaveLength(1);
    expect(await f.store.get(id)).toBeNull();
  });
  it("removes the session when the provider refuses the refresh", async () => {
    const f = fixture(partnerOptions, async () =>
      Response.json({ detail: "revoked" }, { status: 401 }),
    );
    const { id } = await f.manager.begin(tokens);
    f.expire();
    await expect(f.manager.get(id)).rejects.toMatchObject({ status: 401 });
    expect(await f.store.get(id)).toBeNull();
  });
  it("rejects inactive accounts and revokes their newly issued refresh token", async () => {
    const f = fixture(partnerOptions);
    f.api.mockImplementationOnce(async () =>
      Response.json({ ...user, is_active: false }),
    );
    await expect(f.manager.begin(tokens)).rejects.toMatchObject({ status: 403 });
    expect(f.store.values.size).toBe(0);
    expect(f.api.mock.calls.at(-1)?.[0]).toBe("/v1/auth/logout");
  });
  it("does not accept a user identity changed under an existing session", async () => {
    const f = fixture(partnerOptions);
    const { id } = await f.manager.begin(tokens);
    f.api.mockImplementationOnce(async () =>
      Response.json({ ...user, id: "22222222-2222-4222-8222-222222222222" }),
    );
    await expect(f.manager.identity(id)).rejects.toMatchObject({ status: 401 });
    expect(await f.store.get(id)).toBeNull();
  });
  it("retries a proxied request once after a 401 and signs out on the second", async () => {
    const f = fixture(partnerOptions);
    const { id } = await f.manager.begin(tokens);
    f.api.mockImplementationOnce(async () => new Response(null, { status: 401 }));
    const ok = await f.manager.request(id, "/v1/onboarding/applications");
    expect(ok.status).toBe(200);
    expect((await f.store.get(id))?.tokens.access_token).toBe(
      nextTokens.access_token,
    );
    f.api
      .mockImplementationOnce(async () => new Response(null, { status: 401 }))
      .mockImplementationOnce(async () => Response.json(nextTokens))
      .mockImplementationOnce(async () => new Response(null, { status: 401 }));
    await expect(
      f.manager.request(id, "/v1/onboarding/applications"),
    ).rejects.toMatchObject({ status: 401 });
    expect(await f.store.get(id)).toBeNull();
  });
  it("lets identity errors propagate with their original status", async () => {
    const f = fixture(partnerOptions);
    const { id } = await f.manager.begin(tokens);
    f.api.mockImplementationOnce(async () =>
      Response.json({ ...user, is_active: false }),
    );
    await expect(f.manager.identity(id)).rejects.toMatchObject({ status: 403 });
  });
  it.each([
    {},
    { ...tokens, expires_in: -1 },
    { ...tokens, access_token: "tiny" },
    { ...tokens, expires_in: Infinity },
  ])("rejects malformed provider token data: %j", (data) => {
    expect(() => parseTokens(data)).toThrow();
  });
  it("rejects malformed account identifiers", () => {
    expect(() => parseUser({ ...user, id: "../admin" })).toThrow();
  });
});

describe("refresh engine (admin semantics)", () => {
  it("keeps the same device binding through refresh and logout", async () => {
    const f = fixture(adminOptions);
    const { id, session } = await f.manager.begin(tokens, { deviceId: device });
    expect(session.expiresAt - 100000).toBe(8 * 3600000);
    expect(session.deviceId).toBe(device);
    f.expire();
    await f.manager.get(id);
    await f.manager.request(id, "/v1/onboarding/admin/applications");
    await f.manager.logout(id);
    for (const [path, init] of f.api.mock.calls.filter(([path]) =>
      /refresh|logout|applications/.test(path),
    )) {
      expect(new Headers(init?.headers).get("X-Device-Id"), path).toBe(device);
    }
  });
  it("requires a well-formed device id", async () => {
    const f = fixture(adminOptions);
    await expect(f.manager.begin(tokens)).rejects.toMatchObject({
      status: 400,
      message: "Restart administrator sign-in.",
    });
    expect(f.api.mock.calls.at(-1)?.[0]).toBe("/v1/auth/logout");
  });
  it("does not report a return link", async () => {
    const f = fixture(adminOptions);
    const { id } = await f.manager.begin(tokens, { deviceId: device });
    expect("returnAvailable" in (await f.manager.identity(id))).toBe(false);
  });
  it("rejects ordinary accounts even when they have a connected Google identity", async () => {
    const f = fixture(adminOptions);
    f.api.mockImplementationOnce(async () =>
      Response.json({ ...user, role: "patient" }),
    );
    await expect(
      f.manager.begin(tokens, { deviceId: device }),
    ).rejects.toMatchObject({ status: 403 });
    expect(f.store.values.size).toBe(0);
  });
  it("closes the session immediately when the current role loses administrator access", async () => {
    const f = fixture(adminOptions);
    const { id } = await f.manager.begin(tokens, { deviceId: device });
    f.api.mockImplementationOnce(async () =>
      Response.json({ ...user, role: "patient" }),
    );
    await expect(f.manager.identity(id)).rejects.toMatchObject({
      status: 401,
      message: "Administrator access changed. Sign in again.",
    });
    expect(await f.store.get(id)).toBeNull();
  });
  it("closes the session when Google is disconnected", async () => {
    const f = fixture(adminOptions);
    const { id } = await f.manager.begin(tokens, { deviceId: device });
    f.api
      .mockImplementationOnce(async () => Response.json(user))
      .mockImplementationOnce(async () =>
        Response.json({ enabled: true, hosted_domains: ["example.com"] }),
      )
      .mockImplementationOnce(async () => Response.json({ items: [] }));
    await expect(f.manager.identity(id)).rejects.toMatchObject({ status: 401 });
    expect(await f.store.get(id)).toBeNull();
  });
  it("closes the session when the account email changes", async () => {
    const f = fixture(adminOptions);
    const { id } = await f.manager.begin(tokens, { deviceId: device });
    f.api.mockImplementationOnce(async () =>
      Response.json({ ...user, email: "other@example.com" }),
    );
    await expect(f.manager.identity(id)).rejects.toMatchObject({ status: 401 });
    expect(await f.store.get(id)).toBeNull();
  });
});
