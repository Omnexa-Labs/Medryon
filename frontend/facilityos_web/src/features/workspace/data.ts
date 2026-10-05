import { request, RequestError } from "@/lib/api";
import type {
  AvailableService,
  Chart,
  Handoff,
  Identity,
  Page,
  Patient,
  Task,
  Visit,
  Workforce,
} from "@/lib/types";
import type { Coverage } from "@/features/administration/types";
export interface WorkPage {
  items: Task[];
  handoffs: Handoff[];
  next_cursor: string | null;
}
export async function loadWorkspace(
  identity: Identity,
  selected: string | null,
  signal?: AbortSignal,
) {
  const member = identity.context!.membership;
  const [page, staff, work, visits, chart, coverage] = await Promise.all([
    request<Page<Patient>>("/api/facilityos/patients", identity.scope, {
      signal,
    }),
    request<{ items: Workforce[]; services?: AvailableService[] }>(
      "/api/facilityos/workforce",
      identity.scope,
      { signal },
    ),
    member.privileges.includes("work.read")
      ? request<WorkPage>("/api/facilityos/my-work", identity.scope, { signal })
      : Promise.resolve({ items: [], handoffs: [], next_cursor: null }),
    selected
      ? request<Page<Visit>>(
          `/api/facilityos/patients/${selected}/visits`,
          identity.scope,
          { signal },
        )
      : Promise.resolve({ items: [], next_cursor: null }),
    selected && member.role !== "registrar"
      ? request<Chart>(
          `/api/facilityos/patients/${selected}/chart`,
          identity.scope,
          { signal },
        ).catch((error) => {
          if (error instanceof RequestError && error.status === 404)
            return null;
          throw error;
        })
      : Promise.resolve(null),
    member.privileges.includes("coverage.read")
      ? request<Page<Coverage>>("/api/facilityos/coverage", identity.scope, {
          signal,
        })
      : Promise.resolve({ items: [], next_cursor: null }),
  ]);
  // A revoked visit is not an all-or-nothing reload failure that preserves old PHI.
  // Keep an authorized selected patient even when it lies beyond the first page.
  if (chart && !page.items.some((patient) => patient.id === chart.patient.id))
    page.items = [chart.patient, ...page.items];
  return {
    coverage,
    page,
    staff,
    work,
    visits:
      member.role !== "registrar" && !chart
        ? { items: [], next_cursor: null }
        : visits,
    chart,
  };
}
