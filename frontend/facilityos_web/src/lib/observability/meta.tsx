import {
  OBSERVABILITY_META_NAME,
  publicObservabilitySettings,
  serializePublicSettings,
} from "@facilityos/portal-server/observability";

/**
 * Renders the public Sentry/PostHog settings for the browser, read from the
 * runtime environment (`PUBLIC_*`, `SENTRY_RELEASE`) on every request — nothing
 * is baked into the build. React escapes the attribute value and no inline
 * script is involved, so the nonce CSP is unaffected. Server component only;
 * the root layout must render dynamically (`await connection()`).
 */
export function ObservabilityMeta() {
  const settings = publicObservabilitySettings(process.env);
  return (
    <meta
      name={OBSERVABILITY_META_NAME}
      content={serializePublicSettings(settings)}
    />
  );
}
