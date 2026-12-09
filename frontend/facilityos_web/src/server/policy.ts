/** Exact public surface; browser input cannot turn this BFF into a general proxy. */
const uuid = "[0-9a-fA-F-]{36}";
const allowed: Record<string, RegExp[]> = {
  GET: [
    /^administration\/(configuration|members|escalations)$/,
    /^service-inbox$/,
    /^(sessions|notifications|result-reviews)$/,
    /^laboratory\/(worklist|reported)$/,
    new RegExp(`^sessions/${uuid}/appointments$`),
    new RegExp(`^administration/members/${uuid}$`),
    /^coverage$/,
    /^patients$/,
    new RegExp(`^patients/${uuid}/(chart|visits|identity|appointments)$`),
    /^queue$/,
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
    new RegExp(`^escalations/${uuid}/acknowledge$`),
    /^patients$/,
    /^patients\/(search|matches)$/,
    new RegExp(`^patients/${uuid}/(identifiers|medapp-link|demographics)$`),
    new RegExp(`^patient-links/${uuid}/end$`),
    /^(sessions|appointments)$/,
    new RegExp(`^appointments/${uuid}/(cancel|no-show|reschedule|check-in)$`),
    new RegExp(`^notifications/${uuid}/read$`),
    new RegExp(`^orders/${uuid}/(cancel|specimens|reports)$`),
    new RegExp(`^prescriptions/${uuid}/(issue-intents|cancel)$`),
    new RegExp(`^prescription-intents/${uuid}/issue$`),
    new RegExp(`^specimens/${uuid}/(receive|reject)$`),
    new RegExp(`^laboratory/reports/${uuid}/verify$`),
    new RegExp(`^result-reviews/${uuid}/(acknowledge|resolve|take)$`),
    new RegExp(`^patient-identifiers/${uuid}/retire$`),
    new RegExp(`^identity-reviews/${uuid}/resolve$`),
    /^visits$/,
    new RegExp(
      `^visits/${uuid}/(assign|observations|encounters|tasks|complete|allergies|medications|history|conditions|chart-reviews|triage|claim|close|route|orders|prescriptions)$`,
    ),
    new RegExp(`^encounters/${uuid}/notes$`),
    new RegExp(`^notes/${uuid}/sign-intents$`),
    new RegExp(`^sign-intents/${uuid}/finalize$`),
    new RegExp(`^tasks/${uuid}/complete$`),
    new RegExp(`^responsibility-scopes/${uuid}/handoffs$`),
    new RegExp(`^handoffs/${uuid}/accept$`),
    new RegExp(`^handoffs/${uuid}/decline$`),
  ],
  PATCH: [
    new RegExp(`^notes/${uuid}$`),
    new RegExp(`^sessions/${uuid}$`),
    new RegExp(`^prescriptions/${uuid}$`),
    new RegExp(`^laboratory/reports/${uuid}$`),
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
