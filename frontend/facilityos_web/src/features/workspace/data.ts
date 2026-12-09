import { request, RequestError } from "@/lib/api";
import type {
  AvailableService,
  Chart,
  Escalation,
  Handoff,
  ResultReview,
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
  outgoing_handoffs?: Handoff[];
  next_cursor: string | null;
}
const none = <T>(): Page<T> => ({ items: [], next_cursor: null });
async function loadChart(
  identity: Identity,
  patient: string,
  visit: string | null,
  signal?: AbortSignal,
): Promise<Chart | null> {
  try {
    return await request<Chart>(
      `/api/facilityos/patients/${patient}/chart${visit ? `?visit=${visit}` : ""}`,
      identity.scope,
      { signal },
    );
  } catch (error) {
    if (!(error instanceof RequestError) || error.status !== 404) throw error;
    // The chosen visit may have left the care scope while the patient remains in it.
    return visit ? loadChart(identity, patient, null, signal) : null;
  }
}
export async function loadWorkspace(
  identity: Identity,
  selected: string | null,
  signal?: AbortSignal,
  visit: string | null = null,
) {
  const member = identity.context!.membership;
  const registrar = member.role === "registrar";
  const [page, staff, work, registry, chart, coverage, inbox, reviews] =
    await Promise.all([
      request<Page<Patient>>("/api/facilityos/patients", identity.scope, {
        signal,
      }),
      request<{
        items: Workforce[];
        services?: AvailableService[];
        next_cursor?: string | null;
      }>("/api/facilityos/workforce", identity.scope, { signal }),
      member.privileges.includes("work.read")
        ? request<WorkPage>("/api/facilityos/my-work", identity.scope, {
            signal,
          })
        : Promise.resolve({ items: [], handoffs: [], next_cursor: null }),
      selected && registrar
        ? request<Page<Visit>>(
            `/api/facilityos/patients/${selected}/visits`,
            identity.scope,
            { signal },
          )
        : Promise.resolve(none<Visit>()),
      selected && !registrar
        ? loadChart(identity, selected, visit, signal)
        : Promise.resolve(null),
      member.privileges.includes("coverage.read")
        ? request<Page<Coverage>>("/api/facilityos/coverage", identity.scope, {
            signal,
          })
        : Promise.resolve(none<Coverage>()),
      member.privileges.includes("inbox.read")
        ? request<Page<Escalation> & { timers?: { running: boolean } }>(
            "/api/facilityos/service-inbox",
            identity.scope,
            { signal },
          )
        : Promise.resolve<Page<Escalation> & { timers?: { running: boolean } }>(
            none<Escalation>(),
          ),
      member.privileges.includes("result.acknowledge")
        ? request<Page<ResultReview>>(
            "/api/facilityos/result-reviews",
            identity.scope,
            { signal },
          )
        : Promise.resolve(none<ResultReview>()),
    ]);
  // A revoked visit is not an all-or-nothing reload failure that preserves old PHI.
  // Keep an authorized selected patient even when it lies beyond the first page.
  if (chart && !page.items.some((patient) => patient.id === chart.patient.id))
    page.items = [chart.patient, ...page.items];
  return {
    coverage,
    inbox,
    reviews,
    page,
    staff,
    work,
    // Clinical roles see only the visits their authorized chart returned.
    visits: registrar
      ? registry
      : {
          items: chart?.visits ?? [],
          next_cursor: chart?.visits_next_cursor ?? null,
        },
    chart,
  };
}
