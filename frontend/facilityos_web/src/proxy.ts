import { NextRequest, NextResponse } from "next/server";
import {
  contentSecurityPolicy,
  cspNonce,
} from "@medapp/portal-server/security-headers";

/**
 * Per-request, nonce-based Content-Security-Policy. The policy travels on the
 * forwarded request so Next.js applies the nonce to its own inline scripts, and
 * on the response so the browser enforces it. Static headers (HSTS, nosniff,
 * frame denial, permissions) live in `next.config.mjs`.
 */
export function proxy(request: NextRequest) {
  const nonce = cspNonce();
  const csp = contentSecurityPolicy({ nonce });
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
