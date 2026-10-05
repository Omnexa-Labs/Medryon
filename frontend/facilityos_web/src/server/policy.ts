/** Exact public surface; browser input cannot turn this BFF into a general proxy. */
const uuid = "[0-9a-fA-F-]{36}";
const allowed: Record<string, RegExp[]> = {
  GET: [
    /^administration\/(configuration|members)$/,
    new RegExp(`^administration/members/${uuid}$`),
    /^coverage$/,
    /^patients$/,
    new RegExp(`^patients/${uuid}/(chart|visits)$`),
    /^my-work$/,
    /^workforce$/,
    new RegExp(
      `^chart-facts/(allergy|medication|history|condition)/${uuid}/history$`,
    ),
    new RegExp(`^operations/${uuid}$`),
  ],
  POST: [
    /^administration\/(units|services|members)$/,
    new RegExp(
      `^administration/members/${uuid}/(status|privileges|duty|reviews)$`,
    ),
    new RegExp(`^members/${uuid}/respond$`),
    new RegExp(`^coverage/${uuid}/accept$`),
    /^patients$/,
    /^visits$/,
    new RegExp(
      `^visits/${uuid}/(assign|observations|encounters|tasks|complete|allergies|medications|history|conditions|chart-reviews)$`,
    ),
    new RegExp(`^encounters/${uuid}/notes$`),
    new RegExp(`^notes/${uuid}/sign-intents$`),
    new RegExp(`^sign-intents/${uuid}/finalize$`),
    new RegExp(`^tasks/${uuid}/complete$`),
    new RegExp(`^responsibility-scopes/${uuid}/handoffs$`),
    new RegExp(`^handoffs/${uuid}/accept$`),
  ],
  PATCH: [
    new RegExp(`^notes/${uuid}$`),
    new RegExp(`^administration/(facilities|units|services)/${uuid}$`),
  ],
};
export function permitted(path: string[], method: string): string | null {
  if (
    path.some(
      (p) =>
        !p || p.includes("/") || p.includes("%") || p === "." || p === "..",
    )
  )
    return null;
  const value = path.join("/");
  return allowed[method]?.some((rule) => rule.test(value))
    ? `/v1/facilityos/${value}`
    : null;
}
