import { describe, it, expect } from "vitest";
import { permitted } from "@/server/policy";
const id = "33333333-3333-4333-8333-333333333333";
describe("scoped proxy surface", () => {
  it("allows only the manual care contracts", () => {
    expect(permitted(["patients", id, "chart"], "GET")).toBe(
      `/v1/facilityos/patients/${id}/chart`,
    );
    expect(permitted(["sign-intents", id, "finalize"], "POST")).not.toBeNull();
  });
  it.each([
    ["patients", "..", "auth"],
    ["patients%2f.."],
    ["https://example.com"],
    ["patients/../auth"],
    ["admin"],
    ["medication-requests"],
  ])(
    "refuses path traversal, general auth/admin and unimplemented actions: %s",
    (...path) => {
      expect(permitted(path, "POST")).toBeNull();
    },
  );
});
