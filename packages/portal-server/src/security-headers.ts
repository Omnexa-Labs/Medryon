/**
 * Security headers shared by the portals.
 *
 * - `staticSecurityHeaders()` is the fixed list every `next.config` returns for
 *   `/:path*` (nosniff, frame denial, referrer, permissions policy and — in
 *   production builds only — HSTS).
 * - `contentSecurityPolicy()` builds the per-request, nonce-based CSP that each
 *   portal's `proxy.ts` sets. Next.js reads the nonce from the request's
 *   `Content-Security-Policy` header and applies it to its own inline scripts,
 *   so `script-src` needs neither `'unsafe-inline'` nor hashes. Development
 *   builds add `'unsafe-eval'` for React Fast Refresh only.
 */

export interface StaticHeaderOptions {
  /** Defaults to `process.env.NODE_ENV === "production"`. */
  production?: boolean;
  /** Defaults to `camera=(), microphone=(), geolocation=()`. */
  permissionsPolicy?: string;
}

export function staticSecurityHeaders(options: StaticHeaderOptions = {}) {
  const production = options.production ?? process.env.NODE_ENV === "production";
  const headers = [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "no-referrer" },
    {
      key: "Permissions-Policy",
      value:
        options.permissionsPolicy ?? "camera=(), microphone=(), geolocation=()",
    },
  ];
  if (production)
    headers.push({
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains; preload",
    });
  return headers;
}

export interface CspOptions {
  nonce: string;
  /** Defaults to `process.env.NODE_ENV === "production"`. */
  production?: boolean;
  /** Extra origins allowed to serve scripts (admin: Google Identity Services). */
  scriptSrc?: string[];
  /** Extra origins for `connect-src`. */
  connectSrc?: string[];
  /** Extra origins for `frame-src` (default `'none'`). */
  frameSrc?: string[];
  /** Extra origins for `style-src`. */
  styleSrc?: string[];
  /** Extra origins for `img-src`. */
  imgSrc?: string[];
}

export function contentSecurityPolicy(options: CspOptions): string {
  const production = options.production ?? process.env.NODE_ENV === "production";
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "base-uri": ["'self'"],
    "object-src": ["'none'"],
    "frame-ancestors": ["'none'"],
    "form-action": ["'self'"],
    "script-src": [
      "'self'",
      `'nonce-${options.nonce}'`,
      ...(production ? [] : ["'unsafe-eval'"]),
      ...(options.scriptSrc ?? []),
    ],
    // Inline `style` attributes are used by component libraries and by Next
    // itself; scripts are what a nonce protects.
    "style-src": ["'self'", "'unsafe-inline'", ...(options.styleSrc ?? [])],
    "img-src": ["'self'", "data:", "blob:", ...(options.imgSrc ?? [])],
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'", ...(options.connectSrc ?? [])],
    "frame-src": options.frameSrc?.length ? options.frameSrc : ["'none'"],
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
  };
  if (production) directives["upgrade-insecure-requests"] = [];
  return Object.entries(directives)
    .map(([name, values]) =>
      values.length ? `${name} ${values.join(" ")}` : name,
    )
    .join("; ");
}

/** Google Identity Services origins for the admin console's SSO button. */
export const googleIdentityCsp = {
  scriptSrc: ["https://accounts.google.com/gsi/client"],
  connectSrc: ["https://accounts.google.com/gsi/"],
  frameSrc: ["https://accounts.google.com/gsi/"],
  styleSrc: ["https://accounts.google.com/gsi/style"],
};

/** Generates a base64 nonce (128 bits) with the Web Crypto API. */
export function cspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
