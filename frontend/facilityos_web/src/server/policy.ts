/** Exact public surface; browser input cannot turn this BFF into a general proxy. */
const uuid = "[0-9a-fA-F-]{36}";
const allowed: Record<string, RegExp[]> = {
  GET: [
    /^patients$/,
    new RegExp(`^patients/${uuid}/(chart|visits)$`),
    /^my-work$/,
    /^workforce$/,
    new RegExp(`^operations/${uuid}$`),
  ],
  POST: [
    /^patients$/,
    /^visits$/,
    new RegExp(
      `^visits/${uuid}/(assign|observations|encounters|tasks|complete)$`,
    ),
    new RegExp(`^encounters/${uuid}/notes$`),
    new RegExp(`^notes/${uuid}/sign-intents$`),
    new RegExp(`^sign-intents/${uuid}/finalize$`),
    new RegExp(`^tasks/${uuid}/complete$`),
    new RegExp(`^responsibility-scopes/${uuid}/handoffs$`),
    new RegExp(`^handoffs/${uuid}/accept$`),
  ],
  PATCH: [new RegExp(`^notes/${uuid}$`)],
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
