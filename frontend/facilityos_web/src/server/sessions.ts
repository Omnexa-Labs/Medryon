import "server-only";
import Redis from "ioredis";
import { HttpError, createResponseError } from "@facilityos/portal-server/errors";
import { LockedSessionEngine } from "@facilityos/portal-server/locked-session";
import { MemoryCasStore } from "@facilityos/portal-server/memory-store";
import { createApiFetch } from "@facilityos/portal-server/runtime";
import { parseTokens, randomId } from "@facilityos/portal-server/session-manager";
import {
  createCasSessionStore,
  createRedisClient,
  hashedKey,
} from "@facilityos/portal-server/store";
import type { Tokens } from "@facilityos/portal-server/session-types";
import type {
  SessionRecord,
  SessionStore,
  WorkspaceContext,
} from "./session-types";

const responseError = createResponseError({
  unavailable: "The care service is unavailable.",
  errorField: true,
});
const platform = createApiFetch({
  baseUrl: () => process.env.FACILITYOS_WEB_PLATFORM_URL,
  notConfigured: "Identity service is not configured.",
});
const core = createApiFetch({
  baseUrl: () => process.env.FACILITYOS_WEB_API_URL,
  notConfigured: "Care service is not configured.",
});
const messages = {
  expired: "Sign in to continue.",
  scopeChanged: "Your workspace changed. Reload to continue.",
  commitConflict: "Your session changed. Reload to continue.",
  logoutConflict: "Your session changed. Reload to continue.",
  busy: "Your session is busy. Try again.",
  renewFailed: "Your session expired. Sign in again.",
};

export class FacilitySessions extends LockedSessionEngine<SessionRecord> {
  constructor(store: SessionStore) {
    super(store, {
      platformApi: platform,
      platformOf: (s) => (s.demo ? null : s),
      withPlatform: (s, tokens, accessExpiresAt) => ({
        ...s,
        tokens,
        accessExpiresAt,
        context: null,
      }),
      parseTokens,
      responseError,
      messages,
    });
  }
  async begin(tokens: Tokens, demo = false, deviceId = randomId()) {
    const id = randomId();
    const session: SessionRecord = {
      tokens,
      deviceId,
      accessExpiresAt: Date.now() + tokens.expires_in * 1000,
      expiresAt:
        Date.now() +
        Math.min(8 * 3600000, demo ? tokens.expires_in * 1000 : 8 * 3600000),
      scope: this.newScope(),
      revision: 0,
      demo,
      context: null,
    };
    // Core validates the user against server-provisioned grants, never the JWT role.
    try {
      const response = await core("/v1/facilityos/contexts", {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      if (!response.ok) throw await responseError(response);
      const grants = (await response.json()) as {
        items: { id: string; label: string }[];
      };
      if (!grants.items.length)
        throw new HttpError(403, "No active facility membership is available.");
      await this.store.create(id, session);
      return { id, scope: session.scope, grants: grants.items };
    } catch (error) {
      if (!demo)
        await this.revoke(tokens.refresh_token, deviceId).catch(() => {});
      throw error;
    }
  }
  async select(id: string, scope: string, grantId: string) {
    return this.locked(id, scope, async (session, owner) => {
      session = await this.rotatePlatform(id, owner, session);
      const response = await core("/v1/facilityos/contexts", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.tokens.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ grant_id: grantId }),
      });
      if (!response.ok) throw await responseError(response);
      const value = (await response.json()) as WorkspaceContext;
      const next = await this.save(id, owner, session, {
        ...session,
        scope: this.newScope(),
        context: { ...value, grantId },
      });
      return {
        scope: next.scope,
        label: value.label,
        membership: value.membership,
        demo: next.demo,
      };
    });
  }
  async identity(id: string) {
    return this.locked(id, undefined, async (session, owner) => {
      session = await this.rotatePlatform(id, owner, session);
      const grants = await core("/v1/facilityos/contexts", {
        headers: { Authorization: `Bearer ${session.tokens.access_token}` },
      });
      if (!grants.ok) throw await responseError(grants);
      const currentGrants = (await grants.json()).items as {
        id: string;
        label: string;
      }[];
      if (session.context) {
        if (!currentGrants.some((g) => g.id === session.context!.grantId)) {
          session = await this.save(id, owner, session, {
            ...session,
            context: null,
            scope: this.newScope(),
          });
        } else {
          const renewed = await core("/v1/facilityos/contexts", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${session.tokens.access_token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ grant_id: session.context.grantId }),
          });
          if (!renewed.ok) throw await responseError(renewed);
          session = await this.save(id, owner, session, {
            ...session,
            context: {
              ...((await renewed.json()) as WorkspaceContext),
              grantId: session.context.grantId,
            },
          });
        }
      }
      return {
        scope: session.scope,
        context: session.context
          ? {
              label: session.context.label,
              membership: session.context.membership,
            }
          : null,
        grants: currentGrants,
        demo: session.demo,
      };
    });
  }
  async request(id: string, scope: string, path: string, init: RequestInit) {
    return this.locked(id, scope, async (session, owner) => {
      const previous = session.context;
      session = await this.rotatePlatform(id, owner, session);
      let context = session.context;
      if (
        (!context || Date.parse(context.expires_at) <= Date.now() + 15000) &&
        previous
      ) {
        const renew = await core("/v1/facilityos/contexts", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${session.tokens.access_token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ grant_id: previous.grantId }),
        });
        if (!renew.ok) throw await responseError(renew);
        context = {
          ...((await renew.json()) as WorkspaceContext),
          grantId: previous.grantId,
        };
        session = await this.save(id, owner, session, { ...session, context });
      }
      if (!context)
        throw new HttpError(
          409,
          "Choose your facility workspace.",
          "workspace_required",
        );
      return core(path, {
        ...init,
        headers: {
          ...Object.fromEntries(new Headers(init.headers)),
          Authorization: `Bearer ${session.tokens.access_token}`,
          "X-Facility-Context": context.handle,
        },
      });
    });
  }
}

function store(): SessionStore {
  if (
    process.env.FACILITYOS_WEB_DEMO_ACTORS &&
    (process.env.NODE_ENV === "production" ||
      process.env.ENV === "production" ||
      process.env.ENV === "prod")
  )
    throw new Error("Synthetic sign-in is forbidden in production");
  if (process.env.FACILITYOS_WEB_REDIS_URL) {
    const redis = createRedisClient({
      url: () => process.env.FACILITYOS_WEB_REDIS_URL,
      unavailable: "Sessions are temporarily unavailable.",
      Redis,
    }) as () => Redis;
    return createCasSessionStore(redis, hashedKey("medapp:facilityos:web:"));
  }
  if (process.env.NODE_ENV === "production")
    throw new Error("FacilityOS production sessions require Redis");
  return new MemoryCasStore<SessionRecord>();
}
const globalSessions = globalThis as typeof globalThis & {
  facilitySessions?: FacilitySessions;
};
function engine() {
  return (globalSessions.facilitySessions ??= new FacilitySessions(store()));
}
// No credentials, Redis connections or runtime config evaluation during next build.
export const sessions = {
  begin: (tokens: Tokens, demo = false, deviceId?: string) =>
    engine().begin(tokens, demo, deviceId),
  select: (id: string, scope: string, grantId: string) =>
    engine().select(id, scope, grantId),
  identity: (id: string) => engine().identity(id),
  request: (id: string, scope: string, path: string, init: RequestInit) =>
    engine().request(id, scope, path, init),
  logout: (id: string, scope?: string) => engine().logout(id, scope),
};
export { platform };
