import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { it, expect, vi } from "vitest";
import { Documentation } from "@/features/clinical/documentation";
import type { OperationRunner } from "@/features/workspace/use-operation";
import type { Draft, Encounter, Patient } from "@/lib/types";
const patient = {
  id: "patient",
  display_name: "Synthetic Patient",
  mrn: "TEST-1",
} as Patient;
const encounter = {
  id: "encounter",
  version: 1,
  status: "in_progress",
} as Encounter;
const draft = {
  id: "draft",
  version: 1,
  content: "Exact reviewed content",
  status: "draft",
} as Draft;
it("requires separate frozen-content review and professional confirmation", async () => {
  const user = userEvent.setup();
  const execute = vi
    .fn()
    .mockResolvedValue({
      resource: { id: "intent", version: 1, challenge: "challenge" },
    });
  const operations = {
    execute,
    busy: false,
    uncertain: false,
    error: "",
    retry: vi.fn(),
  } as OperationRunner;
  render(
    <Documentation
      patient={patient}
      encounter={encounter}
      draft={draft}
      signed={[]}
      operations={operations}
      onFollowup={vi.fn()}
    />,
  );
  await user.click(screen.getByRole("button", { name: "Review and sign" }));
  expect(execute).toHaveBeenCalledWith("notes/draft/sign-intents", {}, 1);
  expect(
    screen.getByRole("region", { name: "Professional signing review" }),
  ).toHaveTextContent("Exact reviewed content");
  expect(
    screen.getByRole("button", { name: "Confirm and sign" }),
  ).toBeDisabled();
  await user.click(screen.getByRole("checkbox"));
  await user.click(screen.getByRole("button", { name: "Confirm and sign" }));
  expect(execute).toHaveBeenLastCalledWith(
    "sign-intents/intent/finalize",
    { challenge: "challenge", professional_confirmation: true },
    1,
  );
});
it("editing the textarea dismisses an old review", async () => {
  const user = userEvent.setup(),
    execute = vi
      .fn()
      .mockResolvedValue({
        resource: { id: "intent", version: 1, challenge: "challenge" },
      });
  render(
    <Documentation
      patient={patient}
      encounter={encounter}
      draft={draft}
      signed={[]}
      operations={
        {
          execute,
          busy: false,
          uncertain: false,
          error: "",
          retry: vi.fn(),
        } as OperationRunner
      }
      onFollowup={vi.fn()}
    />,
  );
  await user.click(screen.getByRole("button", { name: "Review and sign" }));
  await user.type(
    screen.getByRole("textbox", { name: "Encounter note" }),
    " changed",
  );
  expect(
    screen.queryByRole("region", { name: "Professional signing review" }),
  ).not.toBeInTheDocument();
});
