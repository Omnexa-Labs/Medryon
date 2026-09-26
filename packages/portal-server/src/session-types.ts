/** Provider token pair as returned by the identity service. */
export interface Tokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

/** Minimum account shape every portal session carries. */
export interface BaseWebUser {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  role: string;
}

/** Upstream fetch used by every engine (`/v1/...` paths only). */
export type ApiFetch = (path: string, init?: RequestInit) => Promise<Response>;

/**
 * Store for the refresh engine (partner/admin): a single writer at a time is
 * guaranteed by the lease from `lock`, and `saveIfPresent` refuses to recreate a
 * record that was removed while a refresh was in flight.
 */
export interface RefreshSessionStore<R> {
  get(id: string): Promise<R | null>;
  create(id: string, value: R): Promise<void>;
  saveIfPresent(id: string, value: R): Promise<boolean>;
  remove(id: string): Promise<void>;
  lock(id: string, owner: string): Promise<boolean>;
  unlock(id: string, owner: string): Promise<void>;
}

/** Records handled by the CAS engine carry a per-tab scope and a revision. */
export interface LockedSessionRecord {
  scope: string;
  revision: number;
  expiresAt: number;
}

/**
 * Store for the CAS engine (hms/pms): `commit` succeeds only when the caller
 * still holds the lease and the stored revision is unchanged; `remove(id, scope)`
 * refuses to delete a record whose scope has moved on.
 */
export interface CasSessionStore<R extends LockedSessionRecord> {
  get(id: string): Promise<R | null>;
  create(id: string, value: R): Promise<void>;
  commit(id: string, owner: string, revision: number, value: R): Promise<boolean>;
  remove(id: string, scope?: string): Promise<boolean>;
  lock(id: string, owner: string): Promise<boolean>;
  unlock(id: string, owner: string): Promise<void>;
}

/** Record shape for the refresh engine. */
export interface RefreshSessionRecord<U extends BaseWebUser = BaseWebUser> {
  tokens: Tokens;
  user: U;
  scope: string;
  accessExpiresAt: number;
  expiresAt: number;
  deviceId?: string;
  returnUrl?: string;
}
