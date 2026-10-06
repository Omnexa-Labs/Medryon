import type { Patient, RecordRef, Visit } from "@/lib/types";
export interface Triage extends RecordRef {
  patient_id: string;
  visit_id: string;
  revision: number;
  chief_complaint: string;
  duration: string;
  acuity: string;
  acuity_reason: string;
  consciousness: string;
  pain_score: number | null;
  red_flags: string;
  population_note: string;
  performer_role: string;
  performer_name: string;
  recorded_at: string;
}
export interface PatientSummary {
  id: string;
  mrn: string;
  display_name: string;
  date_of_birth: string | null;
  sex: string;
  identity_certainty: string;
  record_status: string;
}
export interface QueueItem {
  visit: Visit;
  patient: PatientSummary;
  triage: Triage | null;
}
export interface IdentifierInput {
  system: string;
  value: string;
}
export interface IdentifierRecord extends RecordRef, IdentifierInput {
  patient_id: string;
  status: string;
  recorded_at: string;
  retired_at: string | null;
  retired_reason: string;
}
export interface IdentityReview extends RecordRef {
  patient_id: string;
  candidate_id: string;
  reasons: string[];
  opened_reason: string;
  opened_at: string;
  status: string;
  surviving_id: string | null;
  history: { decision: string; reason: string; decided_at: string }[];
  other: PatientSummary;
}
export interface PatientLink extends RecordRef {
  status: string;
  requested_at: string;
  expires_at: string;
  confirmed_at: string | null;
  ended_at: string | null;
  ended_by: string | null;
  ended_reason: string;
}
export interface IdentityDetail {
  patient: Patient;
  identifiers: IdentifierRecord[];
  links?: PatientLink[];
  changes?: {
    id: string;
    before: Record<string, string | null>;
    after: Record<string, string | null>;
    reason: string;
    changed_at: string;
  }[];
  reviews: IdentityReview[];
}
export interface MatchCandidate {
  patient: PatientSummary;
  reasons: string[];
}
export interface IdentityNotice {
  record_status: string;
  related_records: { status: string; mrn: string }[];
}
export const acuities: Record<string, string> = {
  emergency: "Emergency",
  very_urgent: "Very urgent",
  urgent: "Urgent",
  routine: "Routine",
};
export const arrivals: Record<string, string> = {
  walk_in: "Walk-in",
  scheduled: "Scheduled",
  referral: "Referral",
  emergency: "Emergency arrival",
};
export const identifierSystems: Record<string, string> = {
  phone: "Phone number",
  national_id: "National ID card",
  health_insurance: "Health insurance number",
  external_mrn: "Record number from another facility",
};
export const matchReasons: Record<string, string> = {
  identifier: "Same identifier",
  name_and_birth_date: "Same name and date of birth",
  name_and_phone: "Same name and phone number",
  name_birth_date_unknown: "Same name; a date of birth is missing",
};
