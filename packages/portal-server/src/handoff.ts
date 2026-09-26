import { HttpError } from "./errors.js";
import { uuid } from "./session-manager.js";
import type { ApiFetch } from "./session-types.js";

/** One-time handoff code minted by the identity service for the mobile app. */
export const handoffCode = /^[A-Za-z0-9_-]{32,128}$/;

/** Hosts allowed for `http://` (development) return URLs. */
const developmentHosts = ["127.0.0.1", "localhost", "10.0.2.2", "[::1]"];

export interface ReturnValidatorConfig {
  /** Comma-separated allowlist of exact return URIs (before `?`). */
  allowed: () => string | undefined;
  /** Native deep link used when the allowlist is unset, e.g. `medapp://hospital-workspaces`. */
  native: string;
  /** Web fallback path that the native link maps to, e.g. `/hospital-workspaces`. */
  path: string;
}

/**
 * Validates the `return_url` the identity service hands back with a redeemed
 * code: exact allowlist match, no credentials/fragment, HTTPS (or a local
 * development host over HTTP) for web links, and exactly one `handoff_state`
 * query parameter of 32–64 URL-safe characters.
 */
export function createReturnValidator(config: ReturnValidatorConfig) {
  return function validReturn(value: unknown): value is string {
    if (typeof value !== "string" || value.length > 700) return false;
    try {
      const url = new URL(value);
      const base = value.split("?")[0];
      const allowed = (config.allowed() || config.native)
        .split(",")
        .map((v) => v.trim());
      return (
        allowed.includes(base) &&
        !url.username &&
        !url.password &&
        !url.hash &&
        (base === config.native ||
          (url.pathname === config.path &&
            (url.protocol === "https:" ||
              (url.protocol === "http:" &&
                developmentHosts.includes(url.hostname))))) &&
        [...url.searchParams.keys()].join(",") === "handoff_state" &&
        /^[A-Za-z0-9_-]{32,64}$/.test(
          url.searchParams.get("handoff_state") || "",
        )
      );
    } catch {
      return false;
    }
  };
}

export interface HandoffUpstreamConfig {
  api: ApiFetch;
  responseError: (response: Response) => Promise<HttpError>;
  /** Reads the shared server secret; must be >= 32 characters. */
  secret: () => string | undefined;
  /** Header carrying the secret, e.g. `X-Hms-Handoff-Secret`. */
  secretHeader: string;
  /** Upstream path prefix, e.g. `/v1/auth/hospital-handoffs`. */
  pathPrefix: string;
  /** 503 when the secret is missing or too short. */
  notConfigured: string;
  /** Extra headers (e.g. a deployment key) or a configuration failure. */
  extraHeaders?: () => Record<string, string>;
}

/**
 * Calls the identity service's `inspect` / `redeem` handoff stages with the
 * portal's server secret. `redeem` binds the issued tokens to a fresh device id.
 */
export function createHandoffUpstream(config: HandoffUpstreamConfig) {
  return async function upstream(
    stage: "inspect" | "redeem",
    code: string,
    deviceId?: string,
  ) {
    const secret = config.secret();
    if (!secret || secret.length < 32)
      throw new HttpError(503, config.notConfigured);
    const response = await config.api(`${config.pathPrefix}/${stage}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [config.secretHeader]: secret,
        ...(config.extraHeaders?.() ?? {}),
        ...(deviceId ? { "X-Device-Id": deviceId } : {}),
      },
      body: JSON.stringify({ code }),
    });
    if (!response.ok) throw await config.responseError(response);
    return response.json();
  };
}

export interface HandoffDetails {
  user_id: string;
  name: string;
  email: string;
  [key: string]: unknown;
}

/** Checks the `inspect` stage answer has the account fields every portal shows. */
export function parseHandoffDetails(
  details: unknown,
  message = "The MedApp account could not be checked.",
): HandoffDetails {
  const v = details as Record<string, unknown> | null;
  if (
    !v ||
    typeof v.user_id !== "string" ||
    !uuid.test(v.user_id) ||
    typeof v.name !== "string" ||
    typeof v.email !== "string"
  )
    throw new HttpError(502, message);
  return v as HandoffDetails;
}

/** Validates the code submitted by the browser before any upstream call. */
export function parseHandoffCode(code: unknown, message: string): string {
  if (typeof code !== "string" || !handoffCode.test(code))
    throw new HttpError(400, message);
  return code;
}
