import { HttpError } from "./errors.js";
import { randomScope } from "./session-manager.js";
import type {
  ApiFetch,
  CasSessionStore,
  LockedSessionRecord,
  Tokens,
} from "./session-types.js";

/** Provider credential a CAS session may hold (hms: the record itself; pms: `record.platform`). */
export interface PlatformCredential {
  tokens: Tokens;
  deviceId: string;
  accessExpiresAt: number;
}

export interface LockedSessionMessages {
  /** 401 when the record is missing or past `expiresAt`. */
  expired: string;
  /** 409 `session_changed` when the tab's scope no longer matches. */
  scopeChanged: string;
  /** 409 `session_changed` when a commit lost the revision race. */
  commitConflict: string;
  /** 409 `session_changed` when logout lost the scope race. */
  logoutConflict: string;
  /** 503 when the lease could not be acquired in time. */
  busy: string;
  /** 401 when the provider refresh failed (session removed, tokens revoked). */
  renewFailed: string;
}

export interface LockedSessionOptions<R extends LockedSessionRecord> {
  /** Identity-service fetch used for refresh and logout. */
  platformApi: ApiFetch;
  /** Where the provider credential lives in the record (`null` = none). */
  platformOf: (session: R) => PlatformCredential | null;
  /** Returns a copy of the record with rotated provider tokens. */
  withPlatform: (session: R, tokens: Tokens, accessExpiresAt: number) => R;
  parseTokens: (value: unknown) => Tokens;
  responseError: (response: Response) => Promise<HttpError>;
  messages: LockedSessionMessages;
  /** Window before access-token expiry in which a refresh is forced; 30 s. */
  refreshWindowMs?: number;
  /** Lease acquisition attempts (x `pauseMs`); 120 x 100 ms. */
  lockAttempts?: number;
  pauseMs?: number;
}

/**
 * Base engine for the optimistic-concurrency sessions used by hms/pms:
 * every mutation runs under an owner-bound lease (`locked`), persists through a
 * revision-checked `commit` (`save`), and the provider token pair is rotated
 * in place (`rotatePlatform`) with the record removed and the tokens revoked on
 * any failure. Portals extend it with their domain steps (workspace exchange,
 * pharmacy context, ...).
 */
export class LockedSessionEngine<R extends LockedSessionRecord> {
  constructor(
    protected store: CasSessionStore<R>,
    protected options: LockedSessionOptions<R>,
    protected now: () => number = Date.now,
    protected pause: (ms: number) => Promise<void> = (ms) =>
      new Promise<void>((resolve) => setTimeout(resolve, ms)),
  ) {}

  protected get messages() {
    return this.options.messages;
  }

  protected newScope() {
    return randomScope();
  }

  checkScope(session: R, scope: string | null | undefined) {
    if (session.scope !== scope)
      throw new HttpError(409, this.messages.scopeChanged, "session_changed");
  }

  async get(id: string): Promise<R> {
    const session = await this.store.get(id);
    if (!session || session.expiresAt <= this.now())
      throw new HttpError(401, this.messages.expired);
    return session;
  }

  protected async locked<T>(
    id: string,
    scope: string | undefined,
    action: (session: R, owner: string) => Promise<T>,
  ): Promise<T> {
    const owner = randomScope();
    const attempts = this.options.lockAttempts ?? 120;
    for (let attempt = 0; attempt < attempts; attempt++) {
      await this.get(id);
      if (await this.store.lock(id, owner)) {
        try {
          const session = await this.get(id);
          if (scope !== undefined) this.checkScope(session, scope);
          return await action(session, owner);
        } finally {
          // The lease expires independently; cleanup failure must not hide a
          // committed session or a useful upstream error from the browser.
          await this.store.unlock(id, owner).catch(() => {});
        }
      }
      await this.pause(this.options.pauseMs ?? 100);
    }
    throw new HttpError(503, this.messages.busy);
  }

  protected async save(id: string, owner: string, current: R, next: R) {
    const updated = { ...next, revision: current.revision + 1 };
    if (!(await this.store.commit(id, owner, current.revision, updated)))
      throw new HttpError(409, this.messages.commitConflict, "session_changed");
    return updated;
  }

  /**
   * Rotates the provider token pair when the access token is within the
   * refresh window. Persists the rotation before any further upstream work; a
   * failed refresh removes the session and revokes whichever refresh token is
   * still meaningful.
   */
  protected async rotatePlatform(id: string, owner: string, session: R) {
    const platform = this.options.platformOf(session);
    if (!platform) return session;
    if (
      platform.accessExpiresAt >
      this.now() + (this.options.refreshWindowMs ?? 30000)
    )
      return session;
    let tokens: Tokens | undefined;
    try {
      const response = await this.options.platformApi("/v1/auth/refresh", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Device-Id": platform.deviceId,
        },
        body: JSON.stringify({ refresh_token: platform.tokens.refresh_token }),
      });
      if (!response.ok) throw await this.options.responseError(response);
      tokens = this.options.parseTokens(await response.json());
      return await this.save(
        id,
        owner,
        session,
        this.options.withPlatform(
          session,
          tokens,
          this.now() + tokens.expires_in * 1000,
        ),
      );
    } catch {
      await this.store.remove(id).catch(() => {});
      await this.revoke(
        tokens?.refresh_token || platform.tokens.refresh_token,
        platform.deviceId,
      ).catch(() => {});
      throw new HttpError(401, this.messages.renewFailed);
    }
  }

  protected async revoke(refreshToken: string, deviceId: string) {
    const response = await this.options.platformApi("/v1/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Device-Id": deviceId },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!response.ok) throw await this.options.responseError(response);
  }

  async logout(id: string, scope?: string) {
    const session = await this.store.get(id);
    if (!session) return;
    if (scope !== undefined) this.checkScope(session, scope);
    if (!(await this.store.remove(id, scope)))
      throw new HttpError(409, this.messages.logoutConflict, "session_changed");
    const platform = this.options.platformOf(session);
    if (platform)
      await this.revoke(platform.tokens.refresh_token, platform.deviceId);
  }
}
