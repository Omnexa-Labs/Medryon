import type { RecordRef } from "@/lib/types";

export type Section = "allergy" | "medication" | "history" | "condition";
export interface ChartFact extends RecordRef {
  patient_id: string;
  visit_id: string;
  root_id: string;
  revision: number;
  label: string;
  status: string;
  certainty: string;
  source: string;
  source_detail: string;
  effective_at: string;
  recorded_at: string;
  performer_id: string;
  performer_role: string;
  performer_name: string;
  /** Set when the fact was recorded on another record of the same person. */
  origin_mrn?: string | null;
  amends_id: string | null;
  correction_reason: string;
  code_system: string | null;
  code: string | null;
  code_version: string | null;
  reaction?: string;
  severity?: string;
  dose?: string;
  route?: string;
  frequency?: string;
  category?: string;
  detail?: string;
  classification?: string;
  encounter_id?: string | null;
}
export interface ChartReview extends RecordRef {
  visit_id: string;
  section: Section;
  decision: string;
  performer_name: string;
  performer_role: string;
  recorded_at: string;
  source: string;
  source_detail: string;
  facts_hash: string;
  stale: boolean;
}
export interface ChartSection {
  items: ChartFact[];
  facts_hash: string;
  reviews: ChartReview[];
}
export type StructuredChart = Record<Section, ChartSection>;

export const sections: Record<
  Section,
  { title: string; route: string; statuses: string[] }
> = {
  allergy: {
    title: "Allergies",
    route: "allergies",
    statuses: ["active", "inactive", "resolved"],
  },
  medication: {
    title: "Medication reconciliation",
    route: "medications",
    statuses: ["unknown", "taking", "not_taking", "stopped"],
  },
  history: {
    title: "Medical history",
    route: "history",
    statuses: ["active", "resolved"],
  },
  condition: {
    title: "Problems and diagnoses",
    route: "conditions",
    statuses: ["active", "inactive", "resolved"],
  },
};
export const readable = (value: string) => value.replaceAll("_", " ");
export const currentConcern = (fact: ChartFact) =>
  fact.certainty !== "refuted" &&
  ["active", "taking", "unknown"].includes(fact.status);
