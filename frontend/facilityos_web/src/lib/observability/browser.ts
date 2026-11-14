/**
 * Browser side of the observability glue. All policy (validation, filters,
 * SDK options) lives in `@facilityos/portal-server/observability`; this file only
 * reads the settings the root layout rendered into `<head>` for this request.
 * Nothing here reads build-time `NEXT_PUBLIC_*` variables.
 */
import {
  browserSentryOptions,
  readPublicSettings,
} from "@facilityos/portal-server/observability";

/** Settings from `<meta name="medapp-observability">`; all off when absent. */
export function browserObservabilitySettings() {
  return readPublicSettings(typeof document === "undefined" ? null : document);
}

/** `Sentry.init` options for this page, or null when Sentry is off. */
export function sentryBrowserOptions() {
  return browserSentryOptions(browserObservabilitySettings());
}
