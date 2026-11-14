import "server-only";
import { createHttp } from "@facilityos/portal-server/http";

export const http = createHttp({
  cookie: { name: "medapp_facilityos", maxAge: 8 * 3600 },
  origin: () => process.env.FACILITYOS_WEB_ORIGIN,
  onUnauthorized: "keep",
  messages: {
    originUnavailable: "The workspace origin is not configured.",
    originForbidden: "Open this action from the FacilityOS workspace.",
    scopeChanged: "Your workspace changed. Reload to continue.",
    unavailable: "The workspace is temporarily unavailable.",
  },
});
