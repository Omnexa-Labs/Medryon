import { fileURLToPath } from "node:url";
import { staticSecurityHeaders } from "@medapp/portal-server/security-headers";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  agentRules: false,
  output: "standalone",
  // `@medapp/portal-server` is a `file:` link into ../../packages; Turbopack
  // only resolves files under its root, so the root is the repository.
  turbopack: { root: fileURLToPath(new URL("../..", import.meta.url)) },
  poweredByHeader: false,
  // Content-Security-Policy is set per request (nonce) in src/proxy.ts.
  async headers() {
    return [{ source: "/:path*", headers: staticSecurityHeaders() }];
  },
};

export default nextConfig;
