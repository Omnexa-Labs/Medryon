export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
    public uncertain = false,
  ) {
    super(message);
  }
}
const messages: Record<string, string> = {
  version_conflict:
    "This record changed. Reload and review before trying again.",
  sign_context_changed:
    "The chart or signing context changed. Review the latest record again.",
  sign_intent_unavailable:
    "This signing review expired or was already used. Start a new review.",
  resource_unavailable:
    "This record is not available in your current care scope.",
  professional_eligibility_unavailable:
    "Your current professional eligibility could not be confirmed.",
  membership_inactive: "Your facility access is no longer active.",
  approved_signing_authority_unavailable:
    "Institutional signing has not been configured and approved.",
  signed_documentation_required:
    "Sign the encounter documentation before completing the visit.",
  unsigned_draft_remains:
    "An unsigned draft remains. Review it before completing the visit.",
  handoff_documentation_required:
    "Finish encounter documentation before offering responsibility.",
  signing_authority_changed:
    "The institutional signing authority changed. Start a new signing review.",
  idempotency_payload_conflict:
    "This operation key was used with different details. Resolve the earlier request first.",
};
export async function request<T>(
  url: string,
  scope: string,
  init: RequestInit = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      cache: "no-store",
      headers: {
        "X-Session-Scope": scope,
        ...Object.fromEntries(new Headers(init.headers)),
      },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError")
      throw error;
    throw new RequestError(
      "The response was lost. The action may have committed. Retry the same request to resolve its outcome.",
      0,
      true,
    );
  }
  let value;
  try {
    value = await response.json();
  } catch {
    throw new RequestError(
      "The response could not be read. Retry the same request to resolve its outcome.",
      response.status,
      true,
    );
  }
  if (!response.ok) {
    const code = value.error?.code || value.code;
    throw new RequestError(
      messages[code] ||
        (typeof value.detail === "string"
          ? value.detail
          : "The request could not be completed."),
      response.status,
      response.status >= 500,
    );
  }
  return value as T;
}
