import type { RecordRef } from "@/lib/types";
export interface PrescriptionItem {
  medication: string;
  form: string;
  strength: string;
  dose: string;
  route: string;
  frequency: string;
  duration: string;
  quantity: string;
  indication: string;
  instructions: string;
}
export interface Prescription extends RecordRef {
  visit_id: string;
  prescriber_id: string;
  items: PrescriptionItem[];
  valid_until: string;
  repeats_allowed: number;
  note: string;
  replaces_id: string | null;
  status: string;
  ended_reason: string;
}
export interface SafetyReview {
  allergies: {
    id: string;
    label: string;
    reaction: string;
    severity: string;
    certainty: string;
  }[];
  allergy_review: string;
  medications: { id: string; label: string; dose: string; frequency: string }[];
  name_matches: { item: number; medication: string; allergy: string }[];
  checks: Record<string, string>;
}
export interface PrescriptionIntent extends RecordRef {
  prescription_id: string;
  challenge: string;
  expires_at: string;
  safety: SafetyReview;
}
export interface IssuedPrescription extends RecordRef {
  visit_id: string;
  prescription_id: string;
  prescriber_name: string;
  items: PrescriptionItem[];
  valid_until: string;
  repeats_allowed: number;
  note: string;
  safety: SafetyReview;
  safety_override_reason: string;
  signing_scheme: string;
  payload_hash: string;
  replaces_id: string | null;
  issued_at: string;
}
export const blankItem: PrescriptionItem = {
  medication: "",
  form: "",
  strength: "",
  dose: "",
  route: "",
  frequency: "",
  duration: "",
  quantity: "",
  indication: "",
  instructions: "",
};
export const itemFields: [keyof PrescriptionItem, string, boolean][] = [
  ["medication", "Medicine", true],
  ["form", "Form", true],
  ["strength", "Strength", true],
  ["dose", "Dose", true],
  ["route", "Route", true],
  ["frequency", "Frequency", true],
  ["duration", "Duration", true],
  ["quantity", "Quantity to supply", true],
  ["indication", "Indication", true],
  ["instructions", "Instructions for the patient, if any", false],
];
