import * as Sentry from "@sentry/nextjs";
import {
  browserSentryOptions,
  whenPublicSettingsReady,
} from "@facilityos/portal-server/observability";

// Settings come from the request-time `<meta name="medapp-observability">`
// tag; without a valid self-hosted DSN nothing is initialised or sent.
let started = false;
whenPublicSettingsReady(document, (settings) => {
  const options = browserSentryOptions(settings);
  if (!options || started) return;
  Sentry.init(options);
  started = true;
});

export function onRouterTransitionStart(
  ...args: Parameters<typeof Sentry.captureRouterTransitionStart>
) {
  if (started) Sentry.captureRouterTransitionStart(...args);
}
