import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  begin: vi.fn(),
  logout: vi.fn(),
  values: new Map<string, Record<string, unknown>>(),
  locks: new Map<string, string>(),
}));
vi.mock("@/server/sessions", () => ({
  platform: mocks.fetch,
  sessions: { begin: mocks.begin, logout: mocks.logout },
}));
vi.mock("@/server/signin-store", () => ({
  attempts: {
    get: async (id: string) => mocks.values.get(id) ?? null,
    put: async (id: string, value: Record<string, unknown>) => {
      mocks.values.set(id, value);
    },
    remove: async (id: string) => {
      mocks.values.delete(id);
    },
    lock: async (id: string, owner: string) => {
      if (mocks.locks.has(id)) return false;
      mocks.locks.set(id, owner);
      return true;
    },
    unlock: async (id: string, owner: string) => {
      if (mocks.locks.get(id) === owner) mocks.locks.delete(id);
    },
  },
}));
import { signIn, attemptCookie } from "@/server/sign-in";
const tokens = {
  access_token: "private-access",
  refresh_token: "private-refresh",
  expires_in: 3600,
  token_type: "bearer",
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("FACILITYOS_WEB_ORIGIN", "https://facility.invalid");
  mocks.values.clear();
  mocks.locks.clear();
  mocks.fetch.mockResolvedValue(Response.json(tokens));
  mocks.begin.mockResolvedValue({
    id: "b".repeat(64),
    scope: "workspace-scope",
    grants: [{ id: "grant", label: "Synthetic" }],
  });
});
afterEach(() => vi.unstubAllEnvs());
function request(
  body: unknown,
  cookie = "",
  origin = "https://facility.invalid",
) {
  return new NextRequest("https://facility.invalid/api/session/login", {
    method: "POST",
    headers: {
      Origin: origin,
      Cookie: cookie,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}
it("keeps login tokens private and binds refresh to the original platform device", async () => {
  const response = await signIn(
    request({ email: "synthetic@example.invalid", password: "fixture" }),
  );
  expect(response.status).toBe(200);
  expect(JSON.stringify(await response.json())).not.toContain("private-");
  const device = new Headers(mocks.fetch.mock.calls[0][1].headers).get(
    "X-Device-Id",
  );
  expect(device).toMatch(/^[a-f0-9]{64}$/);
  expect(mocks.begin).toHaveBeenCalledWith(
    {
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_in: tokens.expires_in,
    },
    false,
    device,
  );
});
it("holds MFA challenges on the server and prevents cross-tab verification and replay", async () => {
  mocks.fetch.mockResolvedValueOnce(
    Response.json({
      mfa_required: true,
      challenge_token: "private-challenge-value-2026",
      expires_in: 300,
    }),
  );
  const login = await signIn(
    request({ email: "synthetic@example.invalid", password: "fixture" }),
  );
  const result = await login.json();
  expect(result.mfa_required).toBe(true);
  expect(JSON.stringify(result)).not.toContain("private-");
  const [id, attempt] = [...mocks.values.entries()][0];
  const cookie = `${attemptCookie()}=${id}`;
  const stale = await signIn(
    request({ code: "123456", scope: "stale" }, cookie),
    true,
  );
  expect(stale.status).toBe(409);
  expect(mocks.begin).not.toHaveBeenCalled();
  const verified = await signIn(
    request({ code: "123456", scope: result.scope }, cookie),
    true,
  );
  expect(verified.status).toBe(200);
  expect(mocks.fetch.mock.calls.at(-1)![0]).toBe("/v1/auth/two-factor/verify");
  expect(
    new Headers(mocks.fetch.mock.calls.at(-1)![1].headers).get("X-Device-Id"),
  ).toBe(attempt.deviceId);
  const replay = await signIn(
    request({ code: "123456", scope: result.scope }, cookie),
    true,
  );
  expect(replay.status).toBe(401);
});
it("rejects a cross-origin login before sending credentials upstream", async () => {
  expect(
    (
      await signIn(
        request(
          { email: "synthetic@example.invalid", password: "fixture" },
          "",
          "https://other.invalid",
        ),
      )
    ).status,
  ).toBe(403);
  expect(mocks.fetch).not.toHaveBeenCalled();
});
