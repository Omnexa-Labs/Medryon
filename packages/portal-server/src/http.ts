import { HttpError } from "./errors.js";

/**
 * Framework-agnostic HTTP helpers built on the WHATWG `Request`/`Response`.
 * Next.js route handlers accept plain `Response` objects, and `NextRequest` is a
 * `Request`, so nothing here needs `next/server`. Cookies are written straight to
 * `Set-Cookie` headers: never mix these helpers with `NextResponse.cookies.set`
 * on the same response, because that API rewrites every `Set-Cookie` header.
 */

export const isProduction = () => process.env.NODE_ENV === "production";

/** Reads one cookie from the `Cookie` header. */
export function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    const raw = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return undefined;
}

export interface CookieOptions {
  maxAge: number;
  /** Defaults to `isProduction()`. */
  secure?: boolean;
  path?: string;
}

/** Appends an httpOnly, SameSite=Strict cookie to the response. */
export function setCookie<T extends Response>(
  response: T,
  name: string,
  value: string,
  options: CookieOptions,
): T {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path ?? "/"}`,
    `Max-Age=${Math.max(0, Math.floor(options.maxAge))}`,
    "HttpOnly",
  ];
  if (options.secure ?? isProduction()) parts.push("Secure");
  // Same attribute spelling and order as Next's cookie serialiser.
  parts.push("SameSite=strict");
  response.headers.append("Set-Cookie", parts.join("; "));
  return response;
}

/** JSON response that must never be cached by an intermediary or the browser. */
export function privateJson(value: unknown, status = 200): Response {
  return Response.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export interface HttpConfig {
  /** Cookie name without the `__Host-` prefix; production adds the prefix. */
  cookie: { name: string; maxAge: number };
  /** Reads the configured public origin of the portal (e.g. `HMS_WEB_ORIGIN`). */
  origin: () => string | undefined;
  /**
   * `clear` (partner): a 401 error response also expires the session cookie.
   * `keep` (hms/pms/admin): the cookie is left alone so a late response from an
   * old tab cannot clear a newer sign-in; Redis decides whether it is valid.
   */
  onUnauthorized: "clear" | "keep";
  messages: {
    /** 503 when the origin is not configured. */
    originUnavailable: string;
    /** 403 when the Origin header or `sec-fetch-site` does not match. */
    originForbidden: string;
    /** 401 when the session cookie is missing or malformed. */
    signIn?: string;
    /** 409 `session_changed` when `X-Session-Scope` does not match. */
    scopeChanged?: string;
    /** 503 for non-HttpError failures. */
    unavailable?: string;
  };
}

/** Builds the portal's cookie, origin, scope and error helpers. */
export function createHttp(config: HttpConfig) {
  const cookieName = () =>
    isProduction() ? `__Host-${config.cookie.name}` : config.cookie.name;
  function sessionId(request: Request): string {
    const id = readCookie(request, cookieName());
    if (!id || !/^[a-f0-9]{64}$/.test(id))
      throw new HttpError(401, config.messages.signIn ?? "Sign in to continue.");
    return id;
  }
  function originCheck(request: Request) {
    const expected = config.origin();
    if (!expected) throw new HttpError(503, config.messages.originUnavailable);
    if (
      request.headers.get("origin") !== new URL(expected).origin ||
      request.headers.get("sec-fetch-site") === "cross-site"
    )
      throw new HttpError(403, config.messages.originForbidden);
  }
  function setSession<T extends Response>(response: T, id: string): T {
    return setCookie(response, cookieName(), id, {
      maxAge: config.cookie.maxAge,
    });
  }
  function clearSession<T extends Response>(response: T): T {
    return setCookie(response, cookieName(), "", { maxAge: 0 });
  }
  function errorResponse(error: unknown): Response {
    const status = error instanceof HttpError ? error.status : 503;
    const response = privateJson(
      {
        detail:
          error instanceof HttpError
            ? error.message
            : config.messages.unavailable ??
              "The service is temporarily unavailable. Please try again.",
        code: error instanceof HttpError ? error.code : undefined,
      },
      status,
    );
    return status === 401 && config.onUnauthorized === "clear"
      ? clearSession(response)
      : response;
  }
  function scopeCheck(request: Request, scope: string) {
    if (request.headers.get("x-session-scope") !== scope)
      throw new HttpError(
        409,
        config.messages.scopeChanged ??
          "Your signed-in account changed. Reload to continue.",
        "session_changed",
      );
  }
  return {
    cookieName,
    sessionId,
    originCheck,
    privateJson,
    setSession,
    clearSession,
    errorResponse,
    scopeCheck,
  };
}

export type PortalHttp = ReturnType<typeof createHttp>;

/** Reads a request body, rejecting anything larger than `maximum` bytes. */
export async function boundedBody(
  request: Request,
  maximum: number,
): Promise<Uint8Array> {
  const length = request.headers.get("content-length");
  if (length !== null && (!/^[0-9]+$/.test(length) || Number(length) > maximum))
    throw new HttpError(413, "The request is too large.");
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > maximum) {
        await reader.cancel();
        throw new HttpError(413, "The request is too large.");
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

/** Parses a small (<= 16 KiB) JSON object body. */
export async function smallJson(
  request: Request,
  maximum = 16384,
): Promise<Record<string, unknown>> {
  try {
    const result = JSON.parse(
      new TextDecoder().decode(await boundedBody(request, maximum)),
    );
    if (!result || typeof result !== "object" || Array.isArray(result))
      throw new Error();
    return result;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "Enter valid form details.");
  }
}
