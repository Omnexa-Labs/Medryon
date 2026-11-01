import { describe, expect, it } from "vitest";
import {
  createCasSessionStore,
  createRedisClient,
  createRefreshSessionStore,
  hashedKey,
} from "../src/store.js";
import { createAttemptStore } from "../src/signin-store.js";
import type { LockedSessionRecord } from "../src/session-types.js";
import { FakeRedis } from "./fake-redis.js";

const key = hashedKey("medapp:hms:web:");
const id = "a".repeat(64);
const future = () => Date.now() + 8 * 3600000;

describe("redis client accessor", () => {
  it("fails with a 503 HttpError when the URL is unset and reconnects after end", () => {
    let url: string | undefined;
    const fake = new FakeRedis();
    const redis = createRedisClient({
      url: () => url,
      unavailable: "Sign-in is temporarily unavailable.",
      Redis: class {
        constructor(public url: string, public options: unknown) {
          fake.constructed.push({ url, options });
          return fake as never;
        }
      } as never,
    });
    expect(() => redis()).toThrow(
      expect.objectContaining({ status: 503, message: "Sign-in is temporarily unavailable." }),
    );
    url = "redis://127.0.0.1:6379";
    expect(redis()).toBe(fake);
    expect(redis()).toBe(fake);
    expect(fake.constructed).toHaveLength(1);
    expect(fake.constructed[0].options).toMatchObject({ lazyConnect: true, connectTimeout: 1500 });
    fake.status = "end";
    redis();
    expect(fake.constructed).toHaveLength(2);
  });
  it("trusts the configured Memorystore CA for rediss:// only, keeping verification on", () => {
    const fake = new FakeRedis();
    const make = (url: string, ca?: string) =>
      createRedisClient({
        url: () => url,
        unavailable: "x",
        caPem: () => ca,
        Redis: class {
          constructor(public url: string, public options: unknown) {
            fake.constructed.push({ url, options });
            return fake as never;
          }
        } as never,
      })();
    make("rediss://:auth@10.0.0.3:6378/3", "-----BEGIN CERTIFICATE-----\nX\n-----END CERTIFICATE-----");
    make("redis://127.0.0.1:6379", "-----BEGIN CERTIFICATE-----");
    make("rediss://:auth@10.0.0.3:6378/3");
    const [tls, plain, noCa] = fake.constructed.map((c) => c.options as Record<string, unknown>);
    expect(tls.tls).toEqual({ ca: "-----BEGIN CERTIFICATE-----\nX\n-----END CERTIFICATE-----" });
    expect(tls).not.toHaveProperty("tls.rejectUnauthorized");
    expect(plain).not.toHaveProperty("tls");
    expect(noCa).not.toHaveProperty("tls");
  });
  it("hashes the cookie value into the key", () => {
    expect(key(id)).not.toContain(id);
    expect(key(id)).toMatch(/^medapp:hms:web:\{[0-9a-f]{64}\}$/);
  });
});

describe("CAS session store", () => {
  interface R extends LockedSessionRecord {
    label: string;
  }
  function fixture() {
    const redis = new FakeRedis();
    const store = createCasSessionStore<R>(() => redis, key);
    const record: R = { scope: "s1", revision: 0, expiresAt: future(), label: "a" };
    return { redis, store, record };
  }
  it("creates once with a TTL bound to expiresAt and refuses duplicates", async () => {
    const f = fixture();
    await f.store.create(id, f.record);
    expect(f.redis.ttls.get(key(id))).toBeGreaterThan(28700000);
    await expect(f.store.create(id, f.record)).rejects.toMatchObject({ status: 503 });
    expect(await f.store.get(id)).toEqual(f.record);
  });
  it("drops expired records on read", async () => {
    const f = fixture();
    await f.redis.set(key(id), JSON.stringify({ ...f.record, expiresAt: Date.now() - 1 }));
    expect(await f.store.get(id)).toBeNull();
    expect(f.redis.values.has(key(id))).toBe(false);
  });
  it("requires current lock ownership and revision to commit changes", async () => {
    const f = fixture();
    await f.store.create(id, f.record);
    expect(await f.store.lock(id, "first")).toBe(true);
    expect(await f.store.lock(id, "second")).toBe(false);
    expect(await f.store.commit(id, "other", 0, { ...f.record, revision: 1 })).toBe(false);
    expect(await f.store.commit(id, "first", 0, { ...f.record, revision: 1 })).toBe(true);
    expect(await f.store.commit(id, "first", 0, { ...f.record, revision: 2 })).toBe(false);
    await f.store.unlock(id, "other");
    expect(await f.store.lock(id, "second")).toBe(false);
    await f.store.unlock(id, "first");
    expect(await f.store.lock(id, "second")).toBe(true);
  });
  it("cannot restore a signed-out session with a late save", async () => {
    const f = fixture();
    await f.store.create(id, f.record);
    await f.store.lock(id, "owner");
    expect(await f.store.remove(id)).toBe(true);
    expect(await f.store.commit(id, "owner", 0, { ...f.record, revision: 1 })).toBe(false);
    expect(await f.store.get(id)).toBeNull();
  });
  it("atomically rejects stale sign-out after a scope change", async () => {
    const f = fixture();
    await f.store.create(id, f.record);
    await f.store.lock(id, "owner");
    const changed = { ...f.record, scope: "changed", revision: 1 };
    expect(await f.store.commit(id, "owner", 0, changed)).toBe(true);
    expect(await f.store.remove(id, f.record.scope)).toBe(false);
    expect(await f.store.get(id)).toEqual(changed);
    expect(await f.store.remove(id, "changed")).toBe(true);
    expect(await f.store.remove(id, "anything")).toBe(true);
  });
});

describe("refresh session store", () => {
  interface R {
    expiresAt: number;
    tokens?: { access_token: string };
    user?: { id: string };
  }
  function fixture() {
    const redis = new FakeRedis();
    const store = createRefreshSessionStore<R>(() => redis, hashedKey("medapp:partner:"), {
      isValid: (v) => !!v.tokens && !!v.user?.id,
    });
    return { redis, store };
  }
  it("saves only while the record is present", async () => {
    const f = fixture();
    const record = { expiresAt: future(), tokens: { access_token: "t" }, user: { id: "u" } };
    expect(await f.store.saveIfPresent(id, record)).toBe(false);
    await f.store.create(id, record);
    expect(await f.store.saveIfPresent(id, { ...record, tokens: { access_token: "n" } })).toBe(true);
    expect((await f.store.get(id))?.tokens?.access_token).toBe("n");
    await f.store.remove(id);
    expect(await f.store.saveIfPresent(id, record)).toBe(false);
  });
  it("removes structurally invalid or expired records on read", async () => {
    const f = fixture();
    const k = hashedKey("medapp:partner:")(id);
    await f.redis.set(k, JSON.stringify({ expiresAt: future() }));
    expect(await f.store.get(id)).toBeNull();
    await f.redis.set(k, JSON.stringify({ expiresAt: 1, tokens: {}, user: { id: "u" } }));
    expect(await f.store.get(id)).toBeNull();
  });
  it("uses a 15 s refresh lease released only by its owner", async () => {
    const f = fixture();
    expect(await f.store.lock(id, "a")).toBe(true);
    expect(f.redis.ttls.get(hashedKey("medapp:partner:")(id) + ":refresh")).toBe(15000);
    expect(await f.store.lock(id, "b")).toBe(false);
    await f.store.unlock(id, "b");
    expect(await f.store.lock(id, "b")).toBe(false);
    await f.store.unlock(id, "a");
    expect(await f.store.lock(id, "b")).toBe(true);
  });
});

describe("sign-in attempt store", () => {
  it("stores attempts until they expire and leases them per owner", async () => {
    const redis = new FakeRedis();
    const attempts = createAttemptStore<{ expiresAt: number; stage: string }>(
      () => redis,
      (v) => `medapp:admin:signin:{${v}}`,
    );
    await attempts.put("x", { expiresAt: Date.now() + 300000, stage: "mfa" });
    expect((await attempts.get("x"))?.stage).toBe("mfa");
    expect(redis.ttls.get("medapp:admin:signin:{x}")).toBeGreaterThan(290000);
    await attempts.put("y", { expiresAt: Date.now() - 1, stage: "mfa" });
    expect(await attempts.get("y")).toBeNull();
    expect(await attempts.lock("x", "o1")).toBe(true);
    expect(await attempts.lock("x", "o2")).toBe(false);
    await attempts.unlock("x", "o1");
    expect(await attempts.lock("x", "o2")).toBe(true);
    await attempts.remove("x");
    expect(await attempts.get("x")).toBeNull();
  });
});
