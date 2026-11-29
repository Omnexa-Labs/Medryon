import { fileURLToPath } from "node:url";
import { withSentryConfig } from "@sentry/nextjs/config";
import { staticSecurityHeaders } from "@facilityos/portal-server/security-headers";
import { sentryUploadOptions } from "@facilityos/portal-server/observability";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  agentRules: false,
  output: "standalone",
  // `@facilityos/portal-server` is a `file:` link into ../../packages; Turbopack
  // only resolves files under its root, so the root is the repository.
  turbopack: { root: fileURLToPath(new URL("../..", import.meta.url)) },
  poweredByHeader: false,
  // The development indicator floats over the bottom-left of the workspace, where the
  // tablet layout places form actions; build errors still appear in the overlay.
  devIndicators: false,
  // Content-Security-Policy is set per request (nonce) in src/proxy.ts.
  async headers() {
    return [{ source: "/:path*", headers: staticSecurityHeaders() }];
  },
};

// Source maps go to our self-hosted Sentry only, and only when the build has
// SENTRY_AUTH_TOKEN (CI: BuildKit secret on main). With a token the build
// fails unless SENTRY_URL (self-hosted), SENTRY_ORG, SENTRY_PROJECT and
// SENTRY_RELEASE are set; maps are deleted after upload. Without a token the
// config is not wrapped and the build makes no Sentry requests.
const sentryUpload = sentryUploadOptions(process.env);
export default sentryUpload ? withSentryConfig(nextConfig, sentryUpload) : nextConfig;
