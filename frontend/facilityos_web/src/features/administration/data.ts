import { request } from "@/lib/api";
import type { Page } from "@/lib/types";
import type {
  Configuration,
  Coverage,
  EscalationSummary,
  Review,
  Staff,
} from "./types";
export async function loadAdministration(
  scope: string,
  selected: string | null,
  signal?: AbortSignal,
) {
  const [configuration, staff, cases, member, escalations] = await Promise.all([
    request<Configuration>(
      "/api/facilityos/administration/configuration",
      scope,
      { signal },
    ),
    request<Page<Staff>>("/api/facilityos/administration/members", scope, {
      signal,
    }),
    request<Page<Coverage>>("/api/facilityos/coverage", scope, { signal }),
    selected
      ? request<{
          member: Staff;
          reviews: Review[];
          reviews_next_cursor?: string | null;
        }>(`/api/facilityos/administration/members/${selected}`, scope, {
          signal,
        })
      : Promise.resolve(null),
    request<{ items: EscalationSummary[]; timers?: { running: boolean } }>(
      "/api/facilityos/administration/escalations",
      scope,
      { signal },
    ),
  ]);
  return { configuration, staff, cases, member, escalations };
}
