import { act, renderHook } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { useOperation } from "@/features/workspace/use-operation";
afterEach(() => vi.unstubAllGlobals());
it("retries uncertain commands with the same key and exact body", async () => {
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new Error("lost response"))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ state: "committed", resource: { id: "effect" } }),
      ),
    );
  vi.stubGlobal("fetch", fetch);
  const onCommit = vi.fn().mockResolvedValue(undefined);
  const { result } = renderHook(() => useOperation("scope", onCommit));
  await act(async () => {
    await result.current.execute("patients", {
      display_name: "Synthetic",
      mrn: "X",
    });
  });
  expect(result.current.uncertain).toBe(true);
  await act(async () => {
    await result.current.execute("patients", {
      display_name: "Other",
      mrn: "Y",
    });
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  await act(async () => {
    await result.current.retry();
  });
  expect(fetch.mock.calls[0][1].headers["Idempotency-Key"]).toBe(
    fetch.mock.calls[1][1].headers["Idempotency-Key"],
  );
  expect(fetch.mock.calls[0][1].body).toBe(fetch.mock.calls[1][1].body);
  expect(result.current.uncertain).toBe(false);
  expect(onCommit).toHaveBeenCalledOnce();
});
it("does not turn a committed effect into uncertainty when chart refresh fails", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ state: "committed", resource: { id: "effect" } }),
        ),
      ),
  );
  const { result } = renderHook(() =>
    useOperation("scope", async () => {
      throw new Error("refresh unavailable");
    }),
  );
  await act(async () => {
    await result.current.execute("patients", { mrn: "X" });
  });
  expect(result.current.uncertain).toBe(false);
  expect(result.current.error).toContain("action committed");
});
