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
  prescription_not_editable:
    "This prescription can no longer be edited. Reload the chart.",
  prescription_not_cancellable:
    "This prescription was already withdrawn or replaced.",
  prescription_not_replaceable:
    "Only a prescription that is still issued can be replaced.",
  prescription_validity_past: "The valid-until date must be in the future.",
  allergy_match_override_required:
    "State your reason for prescribing a medicine named like a recorded allergy.",
  no_change: "Nothing was changed.",
  identity_changed:
    "This patient's identity records changed. Reload and try again.",
  identity_group_too_large:
    "Too many records are merged for this person. Ask registration to review them.",
  patient_link_exists: "This record already has a link or a pending link code.",
  patient_link_ended: "This link has already ended.",
  session_full: "This clinic session is full. Choose another session.",
  session_unavailable: "This clinic session is closed or has ended.",
  session_has_appointments:
    "Booked patients remain. Cancel or move them before closing the session.",
  session_capacity_below_booked:
    "More patients are already booked than this capacity.",
  session_not_started: "This session has not started yet.",
  appointment_exists:
    "This patient already has an appointment in that session.",
  appointment_not_booked: "This appointment is no longer open.",
  service_queue_full:
    "This service's queue is full. State a reason to add the patient anyway.",
  clinician_at_capacity:
    "This clinician already holds the most active visits the service allows.",
  escalation_lead_ineligible:
    "The service lead must be an active clinician of this service.",
  order_not_awaiting_specimen: "This order is not awaiting a specimen.",
  order_not_cancellable:
    "The laboratory already has the specimen. Ask the laboratory to stop the test.",
  order_not_in_laboratory:
    "The laboratory has not received a specimen for this order.",
  patient_identity_mismatch:
    "The name or MRN you entered is not this order's patient. Do not collect; check the patient.",
  specimen_identity_mismatch:
    "The accession number does not match this specimen. Check the label.",
  specimen_not_collected: "This specimen was already received or rejected.",
  specimen_not_rejectable: "This specimen can no longer be rejected.",
  specimen_has_report: "Values were already entered for this specimen.",
  specimen_not_received: "Receive the specimen before entering values.",
  report_already_verified:
    "This report was already verified. Reload the worklist.",
  amendment_reason_required: "State why the reported result is being amended.",
  result_review_not_open:
    "This result review was already answered or replaced.",
  result_review_not_escalated:
    "This result belongs to its owner. It can be taken over only once it is escalated.",
  escalation_resolved:
    "This escalation is already resolved. Reload the service inbox.",
  escalation_already_acknowledged:
    "A colleague already acknowledged this escalation. Reload the service inbox.",
  invalid_cursor: "This list changed. Reload it and continue.",
  possible_duplicate_review_required:
    "Possible existing records were found. Review them before creating a new record.",
  duplicate_review_reason_required:
    "State why a new record is needed although similar records exist.",
  duplicate_candidates_exceed_review:
    "Too many similar records exist to review here. Add a date of birth or an identifier.",
  patient_record_duplicate:
    "This record is marked as a duplicate. Use the surviving record, or reopen the identity review.",
  waiting_visit_exists:
    "This patient is already waiting for this service. Use the existing arrival.",
  visit_already_assigned:
    "A clinician has already accepted this visit. Reload the queue.",
  receiver_ineligible:
    "This clinician cannot accept responsibility in the selected service right now.",
  receiver_pending_work_ineligible:
    "The receiver needs approved authority for the unfinished tasks and result reviews. Responsibility stays with the sender.",
  handoff_destination_changed:
    "The receiver's service has changed since this offer. Keep the current responsibility and arrange a new handoff.",
  handoff_not_offered: "This handoff already has a decision. Reload to see its current state.",
  retriage_reason_required:
    "State why the triage category is being reassessed.",
  identifier_already_recorded:
    "This identifier is already recorded for the patient.",
  identifier_already_retired: "This identifier was already retired.",
  identity_review_transition_invalid:
    "This identity review changed. Reload it; reopen a decided review before deciding again.",
  visit_closed: "This visit is no longer open.",
  service_unavailable: "This service is not currently available.",
  privilege_disallowed:
    "Your approved privileges do not include this action. Ask your facility administrator.",
  fact_already_superseded:
    "This entry was already corrected. Reload and review its latest revision.",
  chart_review_stale:
    "The facts changed after you reviewed them. Reload the chart and review again.",
  current_facts_require_resolution:
    "Current entries remain. Resolve them before recording that no current items were reported.",
  clinical_confirmation_required:
    "This action requires a clinician. You can retain a separate unconfirmed report.",
  explicit_empty_review_required:
    "Choose no current items reported or unable to review for an empty list.",
  open_encounter_required:
    "A new diagnosis requires your open encounter in the selected visit.",
  chart_section_capacity_exceeded:
    "This chart section exceeds the supported size. Contact your facility administrator.",
  future_effective_time: "The effective date and time cannot be in the future.",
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
/** A read whose criteria contain patient details: sent in the body, never the URL. */
export function query<T>(
  path: string,
  scope: string,
  body: unknown,
  signal?: AbortSignal,
): Promise<T> {
  return request<T>(`/api/facilityos/${path}`, scope, {
    method: "POST",
    signal,
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });
}
