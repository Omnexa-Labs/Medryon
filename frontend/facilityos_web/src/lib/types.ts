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
}
export interface Visit extends RecordRef {
  patient_id: string;
  service: string;
  reason: string;
  status: string;
  registered_at: string;
  disposition: string | null;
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
