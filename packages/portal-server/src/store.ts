import { createHash } from "node:crypto";
import { HttpError } from "./errors.js";
import type {
  CasSessionStore,
  LockedSessionRecord,
  RefreshSessionStore,
} from "./session-types.js";

/**
 * The subset of the ioredis client the stores use. The portal constructs the
 * client (so this package has no runtime dependency and every portal keeps a
 * single copy of ioredis) and injects it through `createRedisClient`.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- ioredis declares dozens
   of overloads per command; a loose shape keeps the real client assignable. */
export interface RedisLike {
  status: string;
  get(key: string): Promise<string | null>;
  set(...args: any[]): Promise<unknown>;
  del(...args: any[]): Promise<unknown>;
  eval(...args: any[]): Promise<unknown>;
  on(event: string, listener: (...args: any[]) => void): unknown;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export interface RedisClientOptions {
  lazyConnect: boolean;
  maxRetriesPerRequest: number;
  connectTimeout: number;
  retryStrategy: () => null;
  /** TLS for `rediss://`: trust exactly this CA (Memorystore's own, not the public roots). */
  tls?: { ca: string };
}
export type RedisConstructor = new (
  url: string,
  options: RedisClientOptions,
) => RedisLike;

export interface RedisClientConfig {
  /** Reads the connection URL (e.g. `process.env.HMS_WEB_REDIS_URL`). */
  url: () => string | undefined;
  /** 503 message when the URL is missing. */
  unavailable: string;
  Redis: RedisConstructor;
  /**
   * PEM of the CA a `rediss://` server certificate must chain to. Memorystore
   * serves TLS with its own CA (Terraform `server_ca_certs`), which no default
   * trust store holds. Defaults to `process.env.REDIS_CA_PEM`.
   */
  caPem?: () => string | undefined;
}

/**
 * Lazily constructed, reconnecting-once client accessor. Command failures
 * surface as rejected promises; the `error` listener keeps ioredis from
 * printing credentials.
 */
export function createRedisClient(config: RedisClientConfig): () => RedisLike {
  let client: RedisLike | undefined;
  return function redis() {
    if (client?.status === "end") client = undefined;
    if (!client) {
      const url = config.url();
      if (!url) throw new HttpError(503, config.unavailable);
      const ca = (config.caPem ?? (() => process.env.REDIS_CA_PEM))()?.trim();
      client = new config.Redis(url, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        connectTimeout: 1500,
        retryStrategy: () => null,
        // Certificate verification stays on: only the trusted root changes.
        ...(url.startsWith("rediss://") && ca ? { tls: { ca } } : {}),
      });
      client.on("error", () => {
        /* Report command failures without logging credentials. */
      });
    }
    return client;
  };
}

/** `prefix{sha256(id)}` — the braces keep a session's keys in one hash slot. */
export const hashedKey = (prefix: string) => (id: string) =>
  `${prefix}{${createHash("sha256").update(id).digest("hex")}}`;

const ttl = (value: { expiresAt: number }) =>
  Math.max(1, Math.ceil((value.expiresAt - Date.now()) / 1000));

const releaseLease =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

export interface CasStoreOptions {
  /** 503 when `SET NX` did not create the record. */
  createFailed?: string;
  /** Lease lifetime; defaults to 60 s. */
  lockTtlMs?: number;
}

/**
 * Optimistic-concurrency store used by hms/pms: `commit` is an atomic Lua
 * compare-and-set on the lease owner and record revision.
 */
export function createCasSessionStore<R extends LockedSessionRecord>(
  redis: () => RedisLike,
  key: (id: string) => string,
  options: CasStoreOptions = {},
): CasSessionStore<R> {
  const lockTtl = options.lockTtlMs ?? 60000;
  const store: CasSessionStore<R> = {
    async get(id) {
      const raw = await redis().get(key(id));
      if (!raw) return null;
      const value = JSON.parse(raw) as R;
      if (value.expiresAt <= Date.now()) {
        await store.remove(id);
        return null;
      }
      return value;
    },
    async create(id, value) {
      if (
        (await redis().set(
          key(id),
          JSON.stringify(value),
          "EX",
          ttl(value),
          "NX",
        )) !== "OK"
      )
        throw new HttpError(
          503,
          options.createFailed ?? "Sign-in could not be saved.",
        );
    },
    async commit(id, owner, revision, value) {
      return Boolean(
        await redis().eval(
          `local old = redis.call('get', KEYS[1])
       if not old or redis.call('get', KEYS[2]) ~= ARGV[1] then return 0 end
       if cjson.decode(old).revision ~= tonumber(ARGV[2]) then return 0 end
       redis.call('set', KEYS[1], ARGV[3], 'EX', ARGV[4]); return 1`,
          2,
          key(id),
          key(id) + ":lock",
          owner,
          revision,
          JSON.stringify(value),
          ttl(value),
        ),
      );
    },
    async remove(id, scope) {
      if (scope === undefined) {
        await redis().del(key(id));
        return true;
      }
      return Boolean(
        await redis().eval(
          `local value = redis.call('get', KEYS[1]); if not value then return 1 end
       if cjson.decode(value).scope ~= ARGV[1] then return 0 end
       redis.call('del', KEYS[1]); return 1`,
          1,
          key(id),
          scope,
        ),
      );
    },
    async lock(id, owner) {
      return (
        (await redis().set(key(id) + ":lock", owner, "PX", lockTtl, "NX")) ===
        "OK"
      );
    },
    async unlock(id, owner) {
      await redis().eval(releaseLease, 1, key(id) + ":lock", owner);
    },
  };
  return store;
}

export interface RefreshStoreOptions<R> {
  /** Extra structural check on read; invalid records are removed. */
  isValid?: (value: R) => boolean;
  /** Lease lifetime; defaults to 15 s. */
  lockTtlMs?: number;
  /** Lease key suffix; defaults to `:refresh`. */
  lockSuffix?: string;
}

/**
 * Store used by the refresh engine (partner/admin): `saveIfPresent` is
 * `SET XX`, so a refresh that lost the race with a sign-out cannot recreate the
 * record.
 */
export function createRefreshSessionStore<R extends { expiresAt: number }>(
  redis: () => RedisLike,
  key: (id: string) => string,
  options: RefreshStoreOptions<R> = {},
): RefreshSessionStore<R> {
  const suffix = options.lockSuffix ?? ":refresh";
  const lockTtl = options.lockTtlMs ?? 15000;
  const store: RefreshSessionStore<R> = {
    async get(id) {
      const raw = await redis().get(key(id));
      if (!raw) return null;
      const value = JSON.parse(raw) as R;
      if (
        value.expiresAt <= Date.now() ||
        (options.isValid && !options.isValid(value))
      ) {
        await store.remove(id);
        return null;
      }
      return value;
    },
    async create(id, value) {
      await redis().set(key(id), JSON.stringify(value), "EX", ttl(value));
    },
    async saveIfPresent(id, value) {
      return Boolean(
        await redis().set(key(id), JSON.stringify(value), "EX", ttl(value), "XX"),
      );
    },
    async remove(id) {
      await redis().del(key(id));
    },
    async lock(id, owner) {
      return (
        (await redis().set(key(id) + suffix, owner, "PX", lockTtl, "NX")) ===
        "OK"
      );
    },
    async unlock(id, owner) {
      await redis().eval(releaseLease, 1, key(id) + suffix, owner);
    },
  };
  return store;
}
