import { randomBytes } from "node:crypto";
import { createResponseError, HttpError } from "./errors.js";
import type {
  ApiFetch,
  BaseWebUser,
  RefreshSessionRecord,
  RefreshSessionStore,
  Tokens,
} from "./session-types.js";

export const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 128-bit random hex; used for per-tab scopes and lease owners. */
export const randomScope = () => randomBytes(16).toString("hex");
/** 256-bit random hex; used for session ids and device ids. */
export const randomId = () => randomBytes(32).toString("hex");

/** Builds the token-pair validator with the portal's error copy. */
export function createTokenParser(
  message = "Sign-in returned an invalid session. Please try again.",
) {
  return function parseTokens(value: unknown): Tokens {
    const v = value as Partial<Tokens> | null;
    if (
      !v ||
      typeof v.access_token !== "string" ||
      typeof v.refresh_token !== "string" ||
      v.access_token.length < 10 ||
      v.refresh_token.length < 10 ||
      v.access_token.length > 8192 ||
      v.refresh_token.length > 8192 ||
      typeof v.expires_in !== "number" ||
      !Number.isFinite(v.expires_in) ||
      v.expires_in < 1 ||
      v.expires_in > 86400
    )
      throw new HttpError(502, message);
    return {
      access_token: v.access_token,
      refresh_token: v.refresh_token,
      expires_in: v.expires_in,
    };
  };
}
export const parseTokens = createTokenParser();

export interface UserParserOptions {
  /** Error for `is_active !== true`: partner/admin 403, hms 401. */
  inactive: { status: number; message: string };
  /** Include `phone: string | null` (partner/admin). */
  phone?: boolean;
  /** 502 message for a malformed account. */
  malformed?: string;
}

/** Builds the `/v1/me` validator with the portal's shape and error copy. */
export function createUserParser<U extends BaseWebUser>(
  options: UserParserOptions,
) {
  return function parseUser(value: unknown): U {
    const v = value as Record<string, unknown> | null;
    if (
      !v ||
      typeof v.id !== "string" ||
      !uuid.test(v.id) ||
      typeof v.email !== "string" ||
      typeof v.first_name !== "string" ||
      typeof v.last_name !== "string" ||
      typeof v.role !== "string"
    )
      throw new HttpError(
        502,
        options.malformed ?? "Your account details could not be loaded.",
      );
    if (v.is_active !== true)
      throw new HttpError(options.inactive.status, options.inactive.message);
    const user: BaseWebUser & { phone?: string | null } = {
      id: v.id,
      email: v.email,
      first_name: v.first_name,
      last_name: v.last_name,
      role: v.role,
    };
    if (options.phone) user.phone = typeof v.phone === "string" ? v.phone : null;
    return user as U;
  };
}

export interface RefreshSessionOptions<U extends BaseWebUser> {
  /** Server-side session lifetime: partner 30 days, admin 8 hours. */
  sessionTtlMs: number;
  parseUser: (value: unknown) => U;
  /**
   * Bind the session to a device id (admin): `begin` requires a 64-hex id and
   * every refresh/logout/proxied call carries `X-Device-Id`.
   */
  deviceId?: boolean;
  /** 400 when `deviceId` is required but malformed. */
  restartMessage?: string;
  /**
   * Re-checked on `begin` and on every `identity()` (admin: role + Google
   * Workspace linkage). Throw `HttpError(403, ...)` to refuse.
   */
  authorize?: (user: U, accessToken: string, api: ApiFetch) => Promise<void>;
  identity?: {
    /** Also compare the email with the stored one (admin). */
    matchEmail?: boolean;
    /**
     * When set, any 401/403 while resolving the identity signs the session out
     * and surfaces as `HttpError(401, failureMessage)` (admin). Otherwise the
     * original error propagates (partner).
     */
    failureMessage?: string;
    /** Report `returnAvailable` in the identity (portals with mobile handoff). */
    returnAvailable?: boolean;
  };
  /** Window before access-token expiry in which a refresh is forced; 30 s. */
  refreshWindowMs?: number;
  /** Maps upstream failures to `HttpError` with the portal's copy. */
  responseError?: (response: Response) => Promise<HttpError>;
}

const defaultResponseError = createResponseError({
  unavailable: "The service is unavailable. Please try again.",
  errorField: true,
});

export interface BeginOptions {
  deviceId?: string;
  returnUrl?: string;
}

export interface RefreshIdentity<U extends BaseWebUser> {
  user: U;
  scope: string;
  returnAvailable?: boolean;
}

/**
 * Server-held session with a refresh-on-demand engine (partner/admin).
 *
 * - `get` refreshes the provider token pair under an owner-bound lease when the
 *   access token is within `refreshWindowMs` of expiry; concurrent callers wait
 *   for the winner and reuse its result (rotation happens exactly once).
 * - Any uncertain refresh outcome (transport error, malformed body, store
 *   removed meanwhile) revokes the token pair instead of retrying rotation.
 * - `request` sends the upstream call with the current bearer, refreshing and
 *   retrying once on 401; a second 401 removes the session.
 * - `logout` deletes the store record first so a concurrent refresh cannot
 *   resurrect it, then revokes the refresh token upstream.
 */
export class RefreshSessionManager<
  U extends BaseWebUser = BaseWebUser,
  R extends RefreshSessionRecord<U> = RefreshSessionRecord<U>,
> {
  constructor(
    protected store: RefreshSessionStore<R>,
    protected api: ApiFetch,
    protected options: RefreshSessionOptions<U>,
    protected now: () => number = Date.now,
    protected pause: (ms: number) => Promise<void> = (ms) =>
      new Promise<void>((resolve) => setTimeout(resolve, ms)),
  ) {}

  private headers(init: RequestInit, session: R, token: string) {
    return {
      ...Object.fromEntries(new Headers(init.headers)),
      Authorization: `Bearer ${token}`,
      ...(this.options.deviceId && session.deviceId
        ? { "X-Device-Id": session.deviceId }
        : {}),
    };
  }

  async begin(
    tokens: Tokens,
    { deviceId, returnUrl }: BeginOptions = {},
  ): Promise<{ id: string; session: R }> {
    try {
      if (this.options.deviceId && !/^[a-f0-9]{64}$/.test(deviceId || ""))
        throw new HttpError(
          400,
          this.options.restartMessage ?? "Restart sign-in.",
        );
      const response = await this.api("/v1/me", {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      if (!response.ok) throw await this.responseError(response);
      const user = this.options.parseUser(await response.json());
      if (this.options.authorize)
        await this.options.authorize(user, tokens.access_token, this.api);
      const id = randomId();
      const session = {
        tokens,
        user,
        scope: randomScope(),
        accessExpiresAt: this.now() + tokens.expires_in * 1000,
        expiresAt: this.now() + this.options.sessionTtlMs,
        ...(this.options.deviceId ? { deviceId } : {}),
        ...(returnUrl ? { returnUrl } : {}),
      } as R;
      await this.store.create(id, session);
      return { id, session };
    } catch (error) {
      await this.revoke(tokens.refresh_token, deviceId).catch(() => {});
      throw error;
    }
  }

  protected responseError(response: Response): Promise<HttpError> {
    return (this.options.responseError ?? defaultResponseError)(response);
  }

  async get(id: string): Promise<R> {
    const session = await this.store.get(id);
    if (!session || session.expiresAt <= this.now())
      throw new HttpError(401, "Your session has expired. Sign in again.");
    return session.accessExpiresAt <=
      this.now() + (this.options.refreshWindowMs ?? 30000)
      ? this.refresh(id, session.tokens.access_token)
      : session;
  }

  private async refresh(id: string, previousToken: string): Promise<R> {
    const owner = randomScope();
    let acquired = false;
    for (let attempt = 0; attempt < 120; attempt++) {
      const current = await this.store.get(id);
      if (!current || current.expiresAt <= this.now())
        throw new HttpError(401, "Your session has expired. Sign in again.");
      if (current.tokens.access_token !== previousToken) return current;
      if (await this.store.lock(id, owner)) {
        acquired = true;
        break;
      }
      await this.pause(100);
    }
    if (!acquired)
      throw new HttpError(
        503,
        "Your session is being refreshed. Please try again.",
      );
    try {
      const current = await this.store.get(id);
      if (!current)
        throw new HttpError(401, "You have signed out. Sign in again.");
      if (current.tokens.access_token !== previousToken) return current;
      let response: Response;
      try {
        response = await this.api("/v1/auth/refresh", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(this.options.deviceId && current.deviceId
              ? { "X-Device-Id": current.deviceId }
              : {}),
          },
          body: JSON.stringify({ refresh_token: current.tokens.refresh_token }),
        });
      } catch {
        // A timeout may follow successful rotation. Do not reuse an uncertain token.
        await this.store.remove(id);
        await this.revoke(
          current.tokens.refresh_token,
          current.deviceId,
        ).catch(() => {});
        throw new HttpError(
          401,
          "Your session could not be renewed. Sign in again.",
        );
      }
      if (!response.ok) {
        if (response.status >= 400) {
          await this.store.remove(id);
          await this.revoke(
            current.tokens.refresh_token,
            current.deviceId,
          ).catch(() => {});
        }
        throw new HttpError(401, "Your session has expired. Sign in again.");
      }
      let tokens: Tokens;
      try {
        tokens = parseTokens(await response.json());
      } catch {
        await this.store.remove(id);
        await this.revoke(
          current.tokens.refresh_token,
          current.deviceId,
        ).catch(() => {});
        throw new HttpError(401, "Please sign in again.");
      }
      const updated = {
        ...current,
        tokens,
        accessExpiresAt: this.now() + tokens.expires_in * 1000,
      };
      try {
        if (!(await this.store.saveIfPresent(id, updated))) {
          await this.revoke(tokens.refresh_token, current.deviceId).catch(
            () => {},
          );
          throw new HttpError(401, "You have signed out. Sign in again.");
        }
      } catch (error) {
        await this.store.remove(id).catch(() => {});
        await this.revoke(tokens.refresh_token, current.deviceId).catch(
          () => {},
        );
        throw error;
      }
      return updated;
    } finally {
      await this.store.unlock(id, owner);
    }
  }

  async request(
    id: string,
    path: string,
    init: RequestInit = {},
  ): Promise<Response> {
    let session = await this.get(id);
    const send = () =>
      this.api(path, {
        ...init,
        headers: this.headers(init, session, session.tokens.access_token),
      });
    let response = await send();
    if (response.status === 401) {
      session = await this.refresh(id, session.tokens.access_token);
      response = await send();
      if (response.status === 401) {
        await this.store.remove(id);
        throw new HttpError(401, "Sign in again to continue.");
      }
    }
    return response;
  }

  async identity(id: string): Promise<RefreshIdentity<U>> {
    const settings = this.options.identity ?? {};
    try {
      const response = await this.request(id, "/v1/me");
      if (!response.ok) throw await this.responseError(response);
      const user = this.options.parseUser(await response.json());
      const session = await this.get(id);
      if (
        user.id !== session.user.id ||
        (settings.matchEmail && user.email !== session.user.email)
      ) {
        await this.logout(id);
        throw new HttpError(401, "Sign in again to continue.");
      }
      if (this.options.authorize)
        await this.options.authorize(
          user,
          session.tokens.access_token,
          this.api,
        );
      return {
        user,
        scope: session.scope,
        ...(settings.returnAvailable
          ? { returnAvailable: !!session.returnUrl }
          : {}),
      };
    } catch (error) {
      if (
        settings.failureMessage &&
        error instanceof HttpError &&
        [401, 403].includes(error.status)
      ) {
        await this.logout(id).catch(() => {});
        throw new HttpError(401, settings.failureMessage);
      }
      throw error;
    }
  }

  protected async revoke(refreshToken: string, deviceId?: string) {
    const response = await this.api("/v1/auth/logout", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(this.options.deviceId && deviceId
          ? { "X-Device-Id": deviceId }
          : {}),
      },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!response.ok) throw await this.responseError(response);
  }

  async logout(id: string) {
    const session = await this.store.get(id);
    // Delete first. A concurrent refresh cannot recreate a signed-out session.
    await this.store.remove(id);
    if (session)
      await this.revoke(session.tokens.refresh_token, session.deviceId);
  }
}
