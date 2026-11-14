import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { MemoryCasStore } from "@facilityos/portal-server/memory-store";
import { FacilitySessions } from "@/server/sessions";
import type { SessionRecord } from "@/server/session-types";
const membership = {
  id: "member",
  role: "clinician",
  service: "outpatient",
  privileges: ["note.sign"],
  version: 1,
};
const grantId = "33333333-3333-4333-8333-333333333333";
beforeEach(() => {
  vi.stubEnv("FACILITYOS_WEB_API_URL", "http://core.invalid");
  vi.stubEnv("FACILITYOS_WEB_PLATFORM_URL", "http://identity.invalid");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("holds credentials server-side and rejects a stale tab after workspace selection", async () => {
  const fetch = vi
    .fn()
    .mockImplementation(async (url: URL, init: RequestInit) => {
      if (init.method === "POST")
        return new Response(
          JSON.stringify({
            handle: "server-only-handle",
            expires_at: new Date(Date.now() + 600000).toISOString(),
            label: "Synthetic",
            membership,
          }),
        );
      return new Response(
        JSON.stringify({ items: [{ id: grantId, label: "Synthetic" }] }),
      );
    });
  vi.stubGlobal("fetch", fetch);
  const sessions = new FacilitySessions(new MemoryCasStore<SessionRecord>());
  const created = await sessions.begin(
    {
      access_token: "server-only-access",
      refresh_token: "unused-demo-refresh",
      expires_in: 3600,
    },
    true,
  );
  const selected = await sessions.select(created.id, created.scope, grantId);
  expect(JSON.stringify(selected)).not.toContain("server-only");
  const identity = await sessions.identity(created.id);
  expect(JSON.stringify(identity)).not.toContain("server-only");
  await expect(
    sessions.request(created.id, created.scope, "/v1/facilityos/patients", {}),
  ).rejects.toThrow("workspace changed");
  await sessions.request(
    created.id,
    selected.scope,
    "/v1/facilityos/patients",
    {
      headers: {
        Authorization: "caller-injected",
        "X-Facility-Context": "caller-injected",
      },
    },
  );
  const headers = fetch.mock.calls.at(-1)![1].headers;
  expect(headers.Authorization).toBe("Bearer server-only-access");
  expect(headers["X-Facility-Context"]).toBe("server-only-handle");
});
it("revoked session cannot be resurrected by a later selection", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ items: [{ id: grantId, label: "Synthetic" }] }),
        ),
      ),
  );
  const sessions = new FacilitySessions(new MemoryCasStore<SessionRecord>());
  const created = await sessions.begin(
    {
      access_token: "synthetic-access",
      refresh_token: "synthetic-refresh",
      expires_in: 3600,
    },
    true,
  );
  await sessions.logout(created.id, created.scope);
  await expect(
    sessions.select(created.id, created.scope, grantId),
  ).rejects.toThrow("Sign in");
});

it("refreshes onboarding state and clears a revoked membership without exposing credentials", async () => {
  let current = { ...membership, status: "invited" };
  let active = true;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (_url: URL, init: RequestInit) =>
        new Response(
          JSON.stringify(
            init.method === "POST"
              ? {
                  handle: "private-handle",
                  expires_at: new Date(Date.now() + 600000).toISOString(),
                  label: "Synthetic",
                  membership: current,
                }
              : { items: active ? [{ id: grantId, label: "Synthetic" }] : [] },
          ),
        ),
    ),
  );
  const sessions = new FacilitySessions(new MemoryCasStore<SessionRecord>());
  const created = await sessions.begin(
    {
      access_token: "private-access",
      refresh_token: "private-refresh",
      expires_in: 3600,
    },
    true,
  );
  await sessions.select(created.id, created.scope, grantId);
  expect((await sessions.identity(created.id)).context?.membership.status).toBe(
    "invited",
  );
  current = { ...current, status: "active" };
  expect((await sessions.identity(created.id)).context?.membership.status).toBe(
    "active",
  );
  active = false;
  const identity = await sessions.identity(created.id);
  expect(identity.context).toBeNull();
  expect(JSON.stringify(identity)).not.toContain("private-");
});
