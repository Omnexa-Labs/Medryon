import type {
  CasSessionStore,
  LockedSessionRecord,
  RefreshSessionStore,
} from "./session-types.js";

/**
 * In-memory stores for tests. They mirror the Redis semantics that matter to
 * the engines: leases are owner-bound, `saveIfPresent` refuses to recreate a
 * removed record, `commit` checks owner + revision, `remove(id, scope)` checks
 * the scope. Values are cloned on the way in and out like a serialising store.
 * Expiry is NOT enforced here; the engines check `expiresAt` themselves with
 * their injected clock.
 */
export class MemoryRefreshStore<R extends { expiresAt: number }>
  implements RefreshSessionStore<R>
{
  values = new Map<string, R>();
  locks = new Map<string, string>();
  async get(id: string) {
    return structuredClone(this.values.get(id) || null);
  }
  async create(id: string, value: R) {
    this.values.set(id, structuredClone(value));
  }
  async saveIfPresent(id: string, value: R) {
    if (!this.values.has(id)) return false;
    this.values.set(id, structuredClone(value));
    return true;
  }
  async remove(id: string) {
    this.values.delete(id);
  }
  async lock(id: string, owner: string) {
    if (this.locks.has(id)) return false;
    this.locks.set(id, owner);
    return true;
  }
  async unlock(id: string, owner: string) {
    if (this.locks.get(id) === owner) this.locks.delete(id);
  }
}

export class MemoryCasStore<R extends LockedSessionRecord>
  implements CasSessionStore<R>
{
  values = new Map<string, R>();
  locks = new Map<string, string>();
  async get(id: string) {
    return structuredClone(this.values.get(id) || null);
  }
  async create(id: string, value: R) {
    if (this.values.has(id)) throw new Error("duplicate session id");
    this.values.set(id, structuredClone(value));
  }
  async commit(id: string, owner: string, revision: number, value: R) {
    if (
      this.locks.get(id) !== owner ||
      this.values.get(id)?.revision !== revision
    )
      return false;
    this.values.set(id, structuredClone(value));
    return true;
  }
  async remove(id: string, scope?: string) {
    if (
      scope !== undefined &&
      this.values.has(id) &&
      this.values.get(id)?.scope !== scope
    )
      return false;
    this.values.delete(id);
    return true;
  }
  async lock(id: string, owner: string) {
    if (this.locks.has(id)) return false;
    this.locks.set(id, owner);
    return true;
  }
  async unlock(id: string, owner: string) {
    if (this.locks.get(id) === owner) this.locks.delete(id);
  }
}
