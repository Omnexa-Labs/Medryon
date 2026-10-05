import type { RecordRef } from "@/lib/types";
export interface Facility extends RecordRef {
  display_name: string;
  organization_name: string;
  country: string;
  timezone: string;
  registration_reference: string;
}
export interface Unit extends RecordRef {
  code: string;
  display_name: string;
  active: boolean;
}
export interface Service extends Unit {
  unit_id: string;
}
export interface Staff extends RecordRef {
  subject: string;
  display_name: string;
  role: string;
  service: string;
  status: string;
  active: boolean;
  on_duty: boolean;
  duty_until: string | null;
  privileges: string[];
  credential_status: string;
  credential_actions: string[];
  eligible_until: string | null;
  credential_reference: string | null;
  credential_sequence: number;
  status_reason: string;
}
export interface Review extends RecordRef {
  evidence_reference: string;
  decision: string;
  reason: string;
  reviewed_at: string;
  issuer: string;
  sequence: number;
}
export interface Configuration {
  facility: Facility;
  units: Unit[];
  services: Service[];
  role_actions: Record<string, string[]>;
  viewer: Staff;
}
export interface Coverage extends RecordRef {
  membership_id: string;
  service: string;
  reason: string;
  status: string;
  scope_count: number;
  task_count: number;
}
