import type { RedisLike } from "./store.js";

const releaseLease =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

/**
 * Short-lived sign-in attempt records (pending MFA / SSO stages) with an
 * owner-bound lease so concurrent submissions of the same attempt serialise.
 * `T` is the portal's attempt shape; it only needs `expiresAt`.
 */
export function createAttemptStore<T extends { expiresAt: number }>(
  redis: () => RedisLike,
  key: (id: string) => string,
  lockTtlMs = 60000,
) {
  return {
    async get(id: string): Promise<T | null> {
      const raw = await redis().get(key(id));
      if (!raw) return null;
      const value = JSON.parse(raw) as T;
      return value.expiresAt > Date.now() ? value : null;
    },
    async put(id: string, value: T) {
      await redis().set(
        key(id),
        JSON.stringify(value),
        "EX",
        Math.max(1, Math.ceil((value.expiresAt - Date.now()) / 1000)),
      );
    },
    async remove(id: string) {
      await redis().del(key(id));
    },
    async lock(id: string, owner: string) {
      return (
        (await redis().set(key(id) + ":lock", owner, "PX", lockTtlMs, "NX")) ===
        "OK"
      );
    },
    async unlock(id: string, owner: string) {
      await redis().eval(releaseLease, 1, key(id) + ":lock", owner);
    },
  };
}

export type AttemptStore<T extends { expiresAt: number }> = ReturnType<
  typeof createAttemptStore<T>
>;
