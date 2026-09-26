import type { RedisLike } from "../src/store.js";

/**
 * In-memory stand-in for the ioredis subset the stores use. `eval` recognises
 * the three Lua scripts the package issues (CAS commit, scoped remove, lease
 * release) and applies their semantics; TTLs are recorded, not enforced.
 */
export class FakeRedis implements RedisLike {
  status = "ready";
  values = new Map<string, string>();
  ttls = new Map<string, number>();
  constructed: { url: string; options: unknown }[] = [];
  async get(key: string) {
    return this.values.get(key) ?? null;
  }
  async set(key: string, value: string, ...args: (string | number)[]) {
    const flags = args.map(String);
    if (flags.includes("NX") && this.values.has(key)) return null;
    if (flags.includes("XX") && !this.values.has(key)) return null;
    this.values.set(key, value);
    const ex = flags.indexOf("EX");
    const px = flags.indexOf("PX");
    if (ex !== -1) this.ttls.set(key, Number(flags[ex + 1]) * 1000);
    if (px !== -1) this.ttls.set(key, Number(flags[px + 1]));
    return "OK";
  }
  async del(key: string) {
    const existed = this.values.delete(key);
    this.ttls.delete(key);
    return existed ? 1 : 0;
  }
  async eval(script: string, numberOfKeys: number, ...args: (string | number)[]) {
    const keys = args.slice(0, numberOfKeys).map(String);
    const argv = args.slice(numberOfKeys).map(String);
    if (script.includes("cjson.decode(old).revision")) {
      const old = this.values.get(keys[0]);
      if (!old || this.values.get(keys[1]) !== argv[0]) return 0;
      if (JSON.parse(old).revision !== Number(argv[1])) return 0;
      await this.set(keys[0], argv[2], "EX", argv[3]);
      return 1;
    }
    if (script.includes("cjson.decode(value).scope")) {
      const value = this.values.get(keys[0]);
      if (!value) return 1;
      if (JSON.parse(value).scope !== argv[0]) return 0;
      await this.del(keys[0]);
      return 1;
    }
    if (script.includes('redis.call("get", KEYS[1]) == ARGV[1]')) {
      if (this.values.get(keys[0]) === argv[0]) return this.del(keys[0]);
      return 0;
    }
    throw new Error("unexpected script: " + script);
  }
  on() {
    return this;
  }
}
