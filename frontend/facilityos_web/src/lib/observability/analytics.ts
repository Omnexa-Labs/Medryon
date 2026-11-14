/**
 * PostHog glue: one sanitized `$pageview` per route, nothing else. Options,
 * the `before_send` allowlist and the reset rules come from
 * `@facilityos/portal-server/observability`; nothing starts unless the
 * request-time settings name our self-hosted PostHog host and key.
 */
import posthog from "posthog-js";
import { createPageviewAnalytics } from "@facilityos/portal-server/observability";
import { browserObservabilitySettings } from "./browser";

export const analytics = createPageviewAnalytics(
  posthog,
  browserObservabilitySettings,
  () => window.location.href,
);
