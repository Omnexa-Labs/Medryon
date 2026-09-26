import { HttpError } from "./errors.js";
import type { ApiFetch } from "./session-types.js";

export interface ApiFetchConfig {
  /** Reads the upstream base URL (origin only, e.g. `HMS_WEB_API_URL`). */
  baseUrl: () => string | undefined;
  /** 503 when the base URL is missing or malformed. */
  notConfigured: string;
  /** 503 when the upstream cannot be reached or times out. */
  unreachable?: string;
  /** Per-path timeout; defaults to 10 s. */
  timeoutMs?: (path: string) => number;
}

/**
 * Upstream fetch with URL validation (http(s) origin only, no credentials, no
 * path/query/fragment), `/v1/` path allowlisting, no caching, no redirects and
 * a hard timeout combined with the caller's abort signal.
 */
export function createApiFetch(config: ApiFetchConfig): ApiFetch {
  return async function apiFetch(path: string, init: RequestInit = {}) {
    let base: URL;
    try {
      base = new URL(config.baseUrl() || "");
      if (
        !["http:", "https:"].includes(base.protocol) ||
        base.username ||
        base.password ||
        base.pathname !== "/" ||
        base.search ||
        base.hash ||
        !path.startsWith("/v1/") ||
        path.includes("..")
      )
        throw new Error();
    } catch {
      throw new HttpError(503, config.notConfigured);
    }
    const timeout = config.timeoutMs?.(path) ?? 10000;
    try {
      return await fetch(new URL(path, base), {
        ...init,
        cache: "no-store",
        redirect: "error",
        signal: init.signal
          ? AbortSignal.any([init.signal, AbortSignal.timeout(timeout)])
          : AbortSignal.timeout(timeout),
      });
    } catch {
      throw new HttpError(
        503,
        config.unreachable ??
          "The service could not be reached. Reload before trying again.",
      );
    }
  };
}

export interface EnvRule {
  name: string;
  /** `url`: http(s) origin; `redis`: redis(s):// URL; `secret`: >= minLength chars. */
  kind: "url" | "redis" | "secret" | "string";
  required?: boolean;
  minLength?: number;
  /** Extra constraint, e.g. HTTPS in production. */
  check?: (value: string) => string | null;
}

/**
 * Validates the portal's server configuration once, at boot, and returns the
 * list of problems. Portals call this from `instrumentation.ts` and fail fast
 * with a clear message instead of answering 503 on the first sign-in.
 */
export function validateEnv(
  rules: EnvRule[],
  env: Record<string, string | undefined> = process.env,
): string[] {
  const problems: string[] = [];
  for (const rule of rules) {
    const value = env[rule.name];
    if (!value) {
      if (rule.required !== false) problems.push(`${rule.name} is not set`);
      continue;
    }
    if (rule.kind === "url" || rule.kind === "redis") {
      let url: URL | undefined;
      try {
        url = new URL(value);
      } catch {
        problems.push(`${rule.name} is not a valid URL`);
        continue;
      }
      const protocols =
        rule.kind === "url" ? ["http:", "https:"] : ["redis:", "rediss:"];
      if (!protocols.includes(url.protocol))
        problems.push(
          `${rule.name} must use ${protocols.map((p) => p.slice(0, -1)).join(" or ")}`,
        );
      if (
        rule.kind === "url" &&
        (url.username ||
          url.password ||
          url.pathname !== "/" ||
          url.search ||
          url.hash)
      )
        problems.push(`${rule.name} must be an origin only (no path or credentials)`);
    }
    if (rule.kind === "secret" && value.length < (rule.minLength ?? 32))
      problems.push(
        `${rule.name} must be at least ${rule.minLength ?? 32} characters`,
      );
    const extra = rule.check?.(value);
    if (extra) problems.push(`${rule.name} ${extra}`);
  }
  return problems;
}

/** Throws a single readable error listing every configuration problem. */
export function assertEnv(
  portal: string,
  rules: EnvRule[],
  env: Record<string, string | undefined> = process.env,
) {
  const problems = validateEnv(rules, env);
  if (problems.length)
    throw new Error(
      `${portal}: invalid server configuration:\n  - ${problems.join("\n  - ")}\nSet the variables above (see .env.example) and restart.`,
    );
}
