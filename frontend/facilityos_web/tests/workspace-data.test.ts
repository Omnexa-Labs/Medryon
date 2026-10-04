import { afterEach, expect, it, vi } from "vitest";
import { loadWorkspace } from "@/features/workspace/data";
import type { Identity } from "@/lib/types";

const identity = {
  scope: "tab-scope",
  context: { membership: { role: "clinician", privileges: ["work.read"] } },
} as Identity;
afterEach(() => vi.unstubAllGlobals());
function responses(chartStatus: number, includeSelected = false) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/chart"))
        return new Response(
          JSON.stringify(
            chartStatus === 404
              ? { code: "resource_unavailable" }
              : { patient: { id: "selected", display_name: "Synthetic" } },
          ),
          { status: chartStatus },
        );
      if (url.endsWith("/visits"))
        return new Response(
          JSON.stringify({
            items: [{ id: "visit", patient_id: "selected" }],
            next_cursor: null,
          }),
        );
      if (url.endsWith("/my-work"))
        return new Response(
          JSON.stringify({ items: [], handoffs: [], next_cursor: null }),
        );
      return new Response(
        JSON.stringify({
          items: includeSelected ? [{ id: "selected" }] : [],
          next_cursor: null,
        }),
      );
    }),
  );
}
it("clears revoked details while returning the newly scoped patient directory", async () => {
  responses(404);
  const result = await loadWorkspace(identity, "selected");
  expect(result.page.items).toEqual([]);
  expect(result.chart).toBeNull();
  expect(result.visits.items).toEqual([]);
});
it("keeps an authorized selected chart beyond the first patient page", async () => {
  responses(200);
  const result = await loadWorkspace(identity, "selected");
  expect(result.page.items[0].id).toBe("selected");
  expect(result.chart?.patient.id).toBe("selected");
});
it("fails the refresh on eligibility denial rather than masking it as an empty chart", async () => {
  responses(403);
  await expect(loadWorkspace(identity, "selected")).rejects.toMatchObject({
    status: 403,
  });
});
