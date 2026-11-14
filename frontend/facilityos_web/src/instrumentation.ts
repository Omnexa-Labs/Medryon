import * as Sentry from "@sentry/nextjs";
import { serverSentryOptions } from "@facilityos/portal-server/observability";

export async function register() {
  // Opt-in error tracking for the Node.js and Edge runtimes, read from the
  // runtime env (SENTRY_DSN → PUBLIC_SENTRY_DSN, self-hosted only) with the
  // shared allowlist filters; a no-op without a valid DSN.
  const sentry = serverSentryOptions(process.env);
  if (sentry) Sentry.init(sentry);
  if (
    process.env.NEXT_RUNTIME !== "nodejs" ||
    process.env.NODE_ENV !== "production"
  )
    return;
  const problems: string[] = [];
  if (!process.env.FACILITYOS_WEB_ORIGIN?.startsWith("https://"))
    problems.push("HTTPS FACILITYOS_WEB_ORIGIN required");
  for (const name of [
    "FACILITYOS_WEB_API_URL",
    "FACILITYOS_WEB_PLATFORM_URL",
    "FACILITYOS_WEB_REDIS_URL",
  ])
    if (!process.env[name]) problems.push(`${name} required`);
  if (process.env.FACILITYOS_WEB_DEMO_ACTORS)
    problems.push("Synthetic credentials forbidden in production");
  if (problems.length)
    throw new Error(`FacilityOS startup configuration: ${problems.join("; ")}`);
}

/** Reports server render/route errors; a no-op while Sentry is not initialised. */
export const onRequestError = Sentry.captureRequestError;
