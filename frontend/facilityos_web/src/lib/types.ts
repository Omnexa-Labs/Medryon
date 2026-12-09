export interface RecordRef {
  id: string;
  version: number;
  facility_id: string;
  type: string;
}
export interface Patient extends RecordRef {
  mrn: string;
  display_name: string;
  identity_certainty: string;
  date_of_birth: string | null;
  chart_revision: number;
  sex?: string;
  record_status?: string;
  duplicate_of?: string | null;
}
export interface Visit extends RecordRef {
  patient_id: string;
  service: string;
  reason: string;
  status: string;
  registered_at: string;
  disposition: string | null;
  arrival_mode?: string;
  acuity?: string | null;
  triaged_at?: string | null;
}
export interface Scope extends RecordRef {
  patient_id: string;
  visit_id: string;
  holder_id: string;
  service: string;
  ended_at: string | null;
}
export interface Encounter extends RecordRef {
  patient_id: string;
  visit_id: string;
  author_id: string;
  status: string;
  started_at: string;
}
export interface Draft extends RecordRef {
  patient_id: string;
  visit_id: string;
  encounter_id: string;
  author_id: string;
  content: string;
  status: string;
  amends_id: string | null;
}
export interface SignedNote extends RecordRef {
  patient_id: string;
  visit_id: string;
  encounter_id: string;
  author_id: string;
  content: string;
  amends_id: string | null;
  signed_at: string;
  signing_scheme: string;
  payload_hash: string;
}
export interface Observation extends RecordRef {
  visit_id: string;
  concept: string;
  value: string;
  unit: string;
  effective_at: string;
  recorded_at: string;
}
export interface Task extends RecordRef {
  patient_id: string;
  visit_id: string;
  owner_id: string;
  title: string;
  due_at: string;
  status: string;
  completion_evidence: string | null;
}
export interface Handoff extends RecordRef {
  patient_id: string;
  visit_id: string;
  summary: string;
  status: string;
  sender_id: string;
  receiver_id: string;
  source_service: string;
  target_service: string;
  decision_reason: string;
  patient?: { display_name: string; mrn: string };
  sender_name?: string;
  receiver_name?: string;
}
export interface Intent extends RecordRef {
  draft_id: string;
  challenge: string;
  expires_at: string;
  payload_hash: string;
}
export interface Page<T> {
  items: T[];
  next_cursor: string | null;
}
export interface Membership {
  status?: string;
  display_name?: string;
  on_duty?: boolean;
  credential_status?: string;
  id: string;
  role: string;
  service: string;
  privileges: string[];
  version: number;
}
export interface Identity {
  scope: string;
  context: { label: string; membership: Membership } | null;
  grants: { id: string; label: string }[];
  demo: boolean;
}
export interface Chart {
  structured?: import("@/features/chart/types").StructuredChart;
  visit_id?: string;
  visits_next_cursor?: string | null;
  identity?: import("@/features/frontdoor/types").IdentityNotice;
  triage?: import("@/features/frontdoor/types").Triage[];
  orders?: Order[];
  specimens?: Specimen[];
  results?: LabResult[];
  result_reviews?: ResultReview[];
  prescriptions?: import("@/features/prescribing/types").Prescription[];
  issued_prescriptions?: import("@/features/prescribing/types").IssuedPrescription[];
  patient: Patient;
  visits: Visit[];
  scopes: Scope[];
  encounters: Encounter[];
  observations: Observation[];
  drafts: Draft[];
  signed_notes: SignedNote[];
  tasks: Task[];
  freshness: { chart_revision: number; authority: string; read_at: string };
}
export interface Receipt<T> {
  operation_id: string;
  state: string;
  resource: T;
  authority: { id: string; epoch: number };
  delivery: { events: string; medapp: string };
}
export interface AvailableService {
  code: string;
  display_name: string;
}
export interface Workforce {
  display_name?: string;
  id: string;
  role: string;
  service: string;
  practitioner_id: string;
  privileges: string[];
}
export interface Escalation extends RecordRef {
  service: string;
  subject_kind: "visit_waiting" | "task_overdue" | "result_unacknowledged";
  subject_id: string;
  due_at: string;
  limit_minutes: number | null;
  opened_at: string;
  status: string;
  acknowledged_at: string | null;
  acknowledged_by_name: string | null;
  acknowledgement_note: string;
  patient: { id: string; mrn: string; display_name?: string };
  visit: {
    id: string;
    acuity: string | null;
    arrival_mode: string;
    registered_at: string;
  } | null;
  task: {
    id: string;
    due_at: string;
    owner_name: string;
    mine: boolean;
  } | null;
  level?: number;
  escalated_to_name?: string | null;
  review?: {
    id: string;
    version: number;
    critical: boolean;
    owner_name: string;
    mine: boolean;
  } | null;
}
export interface ClinicSession extends RecordRef {
  service: string;
  starts_at: string;
  ends_at: string;
  capacity: number;
  booked: number;
  remaining?: number;
  status: string;
  note: string;
}
export interface Appointment extends RecordRef {
  patient_id: string;
  session_id: string;
  service: string;
  reason: string;
  status: string;
  visit_id: string | null;
  ended_reason: string;
  patient: import("@/features/frontdoor/types").PatientSummary;
  session: ClinicSession;
}
export interface Notice extends RecordRef {
  category: string;
  service: string;
  reference_kind: string;
  created_at: string;
  read_at: string | null;
}
export interface Order extends RecordRef {
  patient_id: string;
  visit_id: string;
  test_name: string;
  priority: string;
  clinical_note: string;
  specimen_type: string;
  performing_service: string;
  owner_id: string;
  status: string;
  requested_at: string;
  ended_reason: string;
}
export interface Specimen extends RecordRef {
  order_id: string;
  specimen_type: string;
  accession: string;
  collected_at: string;
  status: string;
  rejected_reason: string;
}
export interface ResultValue {
  analyte: string;
  value: string;
  unit: string;
  reference_range: string;
  flag: string;
}
export interface LabReport extends RecordRef {
  order_id: string;
  values: ResultValue[];
  comment: string;
  status: string;
}
export interface LabResult extends RecordRef {
  order_id: string;
  revision: number;
  status: string;
  values: ResultValue[];
  comment: string;
  critical: boolean;
  verifier_name: string;
  self_verified: boolean;
  amendment_reason: string;
  verified_at: string;
}
export interface ResultReview extends RecordRef {
  patient_id: string;
  visit_id: string;
  order_id: string;
  result_id: string;
  result_revision: number;
  critical: boolean;
  owner_id: string;
  status: string;
  created_at: string;
  outcome: string;
  resolution: string;
  test_name?: string;
  patient?: import("@/features/frontdoor/types").PatientSummary;
}
