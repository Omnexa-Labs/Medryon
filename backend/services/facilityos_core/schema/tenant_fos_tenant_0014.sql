-- FacilityOS tenant store schema at Alembic head fos_tenant_0013.
-- Generated 2026-11-14 by running the frozen Alembic chain (backend/services/facilityos_service/alembic)
-- on PostgreSQL 16 and dumping it with pg_dump --schema-only --no-owner --no-privileges.
-- Applied only to an empty database by facilityos-migrate; never edit it to change a schema.

CREATE FUNCTION public.fos_reject_mutation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
                      BEGIN RAISE EXCEPTION 'immutable facility clinical evidence'; END; $$;

CREATE TABLE public.alembic_version (
    version_num character varying(32) NOT NULL
);

CREATE TABLE public.erasure_fences (
    subject_id character varying(64) NOT NULL,
    request_id character varying(64),
    fenced_at timestamp with time zone NOT NULL
);

CREATE TABLE public.fos_allergy (
    reaction text NOT NULL,
    severity character varying(32) NOT NULL,
    root_id character varying(64) NOT NULL,
    revision integer NOT NULL,
    label text NOT NULL,
    status character varying(32) NOT NULL,
    certainty character varying(32) NOT NULL,
    effective_at timestamp with time zone NOT NULL,
    amends_id character varying(64),
    correction_reason text NOT NULL,
    code_system text,
    code text,
    code_version text,
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    performer_id character varying(64) NOT NULL,
    performer_role character varying(32) NOT NULL,
    performer_name text NOT NULL,
    source character varying(32) NOT NULL,
    source_detail text NOT NULL,
    recorded_at timestamp with time zone NOT NULL,
    CONSTRAINT fos_allergy_certainty_check CHECK (((certainty)::text = ANY ((ARRAY['unconfirmed'::character varying, 'confirmed'::character varying, 'refuted'::character varying])::text[]))),
    CONSTRAINT fos_allergy_check CHECK ((((revision = 1) AND ((root_id)::text = (id)::text) AND (amends_id IS NULL) AND (correction_reason = ''::text)) OR ((revision > 1) AND (amends_id IS NOT NULL) AND (length(correction_reason) > 0)))),
    CONSTRAINT fos_allergy_check1 CHECK ((((status)::text <> 'entered_in_error'::text) OR (amends_id IS NOT NULL))),
    CONSTRAINT fos_allergy_check2 CHECK ((((code_system IS NULL) AND (code IS NULL) AND (code_version IS NULL)) OR ((code_system IS NOT NULL) AND (code IS NOT NULL) AND (code_version IS NOT NULL)))),
    CONSTRAINT fos_allergy_performer_role_check CHECK (((performer_role)::text = ANY ((ARRAY['nurse'::character varying, 'clinician'::character varying])::text[]))),
    CONSTRAINT fos_allergy_source_check CHECK (((source)::text = ANY ((ARRAY['patient'::character varying, 'caregiver'::character varying, 'document'::character varying, 'clinician'::character varying])::text[]))),
    CONSTRAINT fos_allergy_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'inactive'::character varying, 'resolved'::character varying, 'entered_in_error'::character varying])::text[]))),
    CONSTRAINT fos_allergy_version_check CHECK ((version = 1))
);

CREATE TABLE public.fos_appointment (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    session_id character varying(64) NOT NULL,
    service character varying(64) NOT NULL,
    reason text NOT NULL,
    booked_by character varying(64) NOT NULL,
    booked_at timestamp with time zone NOT NULL,
    status character varying(16) NOT NULL,
    visit_id character varying(64),
    reschedule_of character varying(64),
    ended_at timestamp with time zone,
    ended_by character varying(64),
    ended_reason text NOT NULL,
    CONSTRAINT fos_appointment_check CHECK ((((status)::text = 'arrived'::text) = (visit_id IS NOT NULL))),
    CONSTRAINT fos_appointment_check1 CHECK ((((status)::text = ANY ((ARRAY['booked'::character varying, 'arrived'::character varying])::text[])) = (ended_at IS NULL))),
    CONSTRAINT fos_appointment_status_check CHECK (((status)::text = ANY ((ARRAY['booked'::character varying, 'arrived'::character varying, 'cancelled'::character varying, 'rescheduled'::character varying, 'no_show'::character varying])::text[]))),
    CONSTRAINT fos_appointment_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_audit (
    id character varying(64) NOT NULL,
    operation_id character varying(64) NOT NULL,
    actor character varying(64) NOT NULL,
    membership_id character varying(64) NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64),
    action character varying(64) NOT NULL,
    resource_id character varying(64) NOT NULL,
    resource_version integer NOT NULL,
    payload_hash character varying(64) NOT NULL,
    at timestamp with time zone NOT NULL
);

CREATE TABLE public.fos_authority (
    id character varying(64) NOT NULL,
    epoch integer NOT NULL,
    active boolean NOT NULL
);

CREATE TABLE public.fos_chart_review (
    section character varying(32) NOT NULL,
    decision character varying(32) NOT NULL,
    facts_hash character varying(64) NOT NULL,
    fact_ids json NOT NULL,
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    performer_id character varying(64) NOT NULL,
    performer_role character varying(32) NOT NULL,
    performer_name text NOT NULL,
    source character varying(32) NOT NULL,
    source_detail text NOT NULL,
    recorded_at timestamp with time zone NOT NULL,
    CONSTRAINT fos_chart_review_decision_check CHECK (((decision)::text = ANY ((ARRAY['reviewed'::character varying, 'none_reported'::character varying, 'unable_to_review'::character varying])::text[]))),
    CONSTRAINT fos_chart_review_performer_role_check CHECK (((performer_role)::text = ANY ((ARRAY['nurse'::character varying, 'clinician'::character varying])::text[]))),
    CONSTRAINT fos_chart_review_section_check CHECK (((section)::text = ANY ((ARRAY['allergy'::character varying, 'medication'::character varying, 'history'::character varying, 'condition'::character varying])::text[]))),
    CONSTRAINT fos_chart_review_source_check CHECK (((source)::text = ANY ((ARRAY['patient'::character varying, 'caregiver'::character varying, 'document'::character varying, 'clinician'::character varying])::text[]))),
    CONSTRAINT fos_chart_review_version_check CHECK ((version = 1))
);

CREATE TABLE public.fos_clinic_session (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    service character varying(64) NOT NULL,
    starts_at timestamp with time zone NOT NULL,
    ends_at timestamp with time zone NOT NULL,
    capacity integer NOT NULL,
    booked integer NOT NULL,
    clinician_id character varying(64),
    status character varying(16) NOT NULL,
    note text NOT NULL,
    CONSTRAINT fos_clinic_session_check CHECK ((ends_at > starts_at)),
    CONSTRAINT fos_clinic_session_check1 CHECK (((capacity > 0) AND (booked >= 0) AND (booked <= capacity))),
    CONSTRAINT fos_clinic_session_status_check CHECK (((status)::text = ANY ((ARRAY['open'::character varying, 'closed'::character varying])::text[]))),
    CONSTRAINT fos_clinic_session_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_condition (
    classification character varying(32) NOT NULL,
    encounter_id character varying(64),
    root_id character varying(64) NOT NULL,
    revision integer NOT NULL,
    label text NOT NULL,
    status character varying(32) NOT NULL,
    certainty character varying(32) NOT NULL,
    effective_at timestamp with time zone NOT NULL,
    amends_id character varying(64),
    correction_reason text NOT NULL,
    code_system text,
    code text,
    code_version text,
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    performer_id character varying(64) NOT NULL,
    performer_role character varying(32) NOT NULL,
    performer_name text NOT NULL,
    source character varying(32) NOT NULL,
    source_detail text NOT NULL,
    recorded_at timestamp with time zone NOT NULL,
    CONSTRAINT fos_condition_certainty_check CHECK (((certainty)::text = ANY ((ARRAY['unconfirmed'::character varying, 'confirmed'::character varying, 'refuted'::character varying])::text[]))),
    CONSTRAINT fos_condition_check CHECK (((((classification)::text = 'problem'::text) AND (encounter_id IS NULL)) OR (((classification)::text = 'encounter_diagnosis'::text) AND (encounter_id IS NOT NULL)))),
    CONSTRAINT fos_condition_check1 CHECK ((((revision = 1) AND ((root_id)::text = (id)::text) AND (amends_id IS NULL) AND (correction_reason = ''::text)) OR ((revision > 1) AND (amends_id IS NOT NULL) AND (length(correction_reason) > 0)))),
    CONSTRAINT fos_condition_check2 CHECK ((((status)::text <> 'entered_in_error'::text) OR (amends_id IS NOT NULL))),
    CONSTRAINT fos_condition_check3 CHECK ((((code_system IS NULL) AND (code IS NULL) AND (code_version IS NULL)) OR ((code_system IS NOT NULL) AND (code IS NOT NULL) AND (code_version IS NOT NULL)))),
    CONSTRAINT fos_condition_performer_role_check CHECK (((performer_role)::text = ANY ((ARRAY['nurse'::character varying, 'clinician'::character varying])::text[]))),
    CONSTRAINT fos_condition_source_check CHECK (((source)::text = ANY ((ARRAY['patient'::character varying, 'caregiver'::character varying, 'document'::character varying, 'clinician'::character varying])::text[]))),
    CONSTRAINT fos_condition_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'inactive'::character varying, 'resolved'::character varying, 'entered_in_error'::character varying])::text[]))),
    CONSTRAINT fos_condition_version_check CHECK ((version = 1))
);

CREATE TABLE public.fos_coverage_case (
    membership_id character varying(64) NOT NULL,
    service character varying(64) NOT NULL,
    reason text NOT NULL,
    status character varying(32) NOT NULL,
    created_at timestamp with time zone NOT NULL,
    accepted_by character varying(64),
    accepted_at timestamp with time zone,
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL
);

CREATE TABLE public.fos_credential_review (
    membership_id character varying(64) NOT NULL,
    reviewer_id character varying(64) NOT NULL,
    evidence_reference text NOT NULL,
    decision character varying(32) NOT NULL,
    reason text NOT NULL,
    assertion_hash character varying(64) NOT NULL,
    issuer text NOT NULL,
    sequence integer NOT NULL,
    eligibility_snapshot json NOT NULL,
    reviewed_at timestamp with time zone NOT NULL,
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL
);

CREATE TABLE public.fos_demographic_change (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    before json NOT NULL,
    after json NOT NULL,
    reason text NOT NULL,
    changed_by character varying(64) NOT NULL,
    changed_at timestamp with time zone NOT NULL,
    CONSTRAINT fos_demographic_change_reason_check CHECK ((length(reason) > 0)),
    CONSTRAINT fos_demographic_change_version_check CHECK ((version = 1))
);

CREATE TABLE public.fos_draft (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    encounter_id character varying(64) NOT NULL,
    author_id character varying(64) NOT NULL,
    content text NOT NULL,
    status text NOT NULL,
    amends_id character varying(64),
    CONSTRAINT fos_draft_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_encounter (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    scope_id character varying(64) NOT NULL,
    author_id character varying(64) NOT NULL,
    status text NOT NULL,
    started_at timestamp with time zone NOT NULL,
    CONSTRAINT fos_encounter_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_escalation (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    service character varying(64) NOT NULL,
    subject_kind character varying(32) NOT NULL,
    subject_id character varying(64) NOT NULL,
    due_at timestamp with time zone NOT NULL,
    limit_minutes integer,
    opened_at timestamp with time zone NOT NULL,
    status character varying(16) NOT NULL,
    acknowledged_by character varying(64),
    acknowledged_at timestamp with time zone,
    acknowledgement_note text NOT NULL,
    resolved_at timestamp with time zone,
    resolution character varying(64) NOT NULL,
    level integer DEFAULT 1 NOT NULL,
    escalated_at timestamp with time zone,
    escalated_to character varying(64),
    CONSTRAINT ck_fos_escalation_level CHECK (((level = ANY (ARRAY[1, 2])) AND ((level = 2) = (escalated_at IS NOT NULL)))),
    CONSTRAINT fos_escalation_check CHECK (((acknowledged_by IS NULL) = (acknowledged_at IS NULL))),
    CONSTRAINT fos_escalation_check1 CHECK (((((status)::text = 'open'::text) AND (resolved_at IS NULL) AND ((resolution)::text = ''::text)) OR (((status)::text = 'resolved'::text) AND (resolved_at IS NOT NULL) AND (length((resolution)::text) > 0)))),
    CONSTRAINT fos_escalation_status_check CHECK (((status)::text = ANY ((ARRAY['open'::character varying, 'resolved'::character varying])::text[]))),
    CONSTRAINT fos_escalation_subject_kind_check CHECK (((subject_kind)::text = ANY ((ARRAY['visit_waiting'::character varying, 'task_overdue'::character varying, 'result_unacknowledged'::character varying])::text[]))),
    CONSTRAINT fos_escalation_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_facility (
    display_name text NOT NULL,
    organization_name text NOT NULL,
    country character varying(2) NOT NULL,
    timezone character varying(64) NOT NULL,
    registration_reference text NOT NULL,
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL
);

CREATE TABLE public.fos_handoff (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    scope_id character varying(64) NOT NULL,
    scope_version integer NOT NULL,
    sender_id character varying(64) NOT NULL,
    receiver_id character varying(64) NOT NULL,
    summary text NOT NULL,
    status text NOT NULL,
    accepted_at timestamp with time zone,
    CONSTRAINT fos_handoff_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_heartbeat (
    component character varying(32) NOT NULL,
    beat_at timestamp with time zone NOT NULL
);

CREATE TABLE public.fos_history (
    category character varying(32) NOT NULL,
    detail text NOT NULL,
    root_id character varying(64) NOT NULL,
    revision integer NOT NULL,
    label text NOT NULL,
    status character varying(32) NOT NULL,
    certainty character varying(32) NOT NULL,
    effective_at timestamp with time zone NOT NULL,
    amends_id character varying(64),
    correction_reason text NOT NULL,
    code_system text,
    code text,
    code_version text,
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    performer_id character varying(64) NOT NULL,
    performer_role character varying(32) NOT NULL,
    performer_name text NOT NULL,
    source character varying(32) NOT NULL,
    source_detail text NOT NULL,
    recorded_at timestamp with time zone NOT NULL,
    CONSTRAINT fos_history_certainty_check CHECK (((certainty)::text = ANY ((ARRAY['unconfirmed'::character varying, 'confirmed'::character varying, 'refuted'::character varying])::text[]))),
    CONSTRAINT fos_history_check CHECK ((((revision = 1) AND ((root_id)::text = (id)::text) AND (amends_id IS NULL) AND (correction_reason = ''::text)) OR ((revision > 1) AND (amends_id IS NOT NULL) AND (length(correction_reason) > 0)))),
    CONSTRAINT fos_history_check1 CHECK ((((status)::text <> 'entered_in_error'::text) OR (amends_id IS NOT NULL))),
    CONSTRAINT fos_history_check2 CHECK ((((code_system IS NULL) AND (code IS NULL) AND (code_version IS NULL)) OR ((code_system IS NOT NULL) AND (code IS NOT NULL) AND (code_version IS NOT NULL)))),
    CONSTRAINT fos_history_performer_role_check CHECK (((performer_role)::text = ANY ((ARRAY['nurse'::character varying, 'clinician'::character varying])::text[]))),
    CONSTRAINT fos_history_source_check CHECK (((source)::text = ANY ((ARRAY['patient'::character varying, 'caregiver'::character varying, 'document'::character varying, 'clinician'::character varying])::text[]))),
    CONSTRAINT fos_history_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'resolved'::character varying, 'entered_in_error'::character varying])::text[]))),
    CONSTRAINT fos_history_version_check CHECK ((version = 1))
);

CREATE TABLE public.fos_identity_review (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    candidate_id character varying(64) NOT NULL,
    reasons json NOT NULL,
    opened_by character varying(64) NOT NULL,
    opened_reason text NOT NULL,
    opened_at timestamp with time zone NOT NULL,
    status character varying(16) NOT NULL,
    surviving_id character varying(64),
    history json NOT NULL,
    CONSTRAINT fos_identity_review_check CHECK (((patient_id)::text <> (candidate_id)::text)),
    CONSTRAINT fos_identity_review_check1 CHECK (((((status)::text = 'duplicate'::text) = (surviving_id IS NOT NULL)) AND ((surviving_id IS NULL) OR (((surviving_id)::text = (patient_id)::text) OR ((surviving_id)::text = (candidate_id)::text))))),
    CONSTRAINT fos_identity_review_status_check CHECK (((status)::text = ANY ((ARRAY['open'::character varying, 'distinct'::character varying, 'duplicate'::character varying])::text[]))),
    CONSTRAINT fos_identity_review_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_issued_prescription (
    prescription_id character varying(64) NOT NULL,
    intent_id character varying(64) NOT NULL,
    prescriber_id character varying(64) NOT NULL,
    prescriber_name text NOT NULL,
    items json NOT NULL,
    valid_until character varying(10) NOT NULL,
    repeats_allowed integer NOT NULL,
    note text NOT NULL,
    safety json NOT NULL,
    safety_override_reason text NOT NULL,
    payload_hash character varying(64) NOT NULL,
    signature text NOT NULL,
    signing_key_id character varying(64) NOT NULL,
    signing_scheme text NOT NULL,
    signing_approval_reference text NOT NULL,
    replaces_id character varying(64),
    issued_at timestamp with time zone NOT NULL,
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    CONSTRAINT fos_issued_prescription_version_check CHECK ((version = 1))
);

CREATE TABLE public.fos_lab_report (
    order_id character varying(64) NOT NULL,
    specimen_id character varying(64) NOT NULL,
    "values" json NOT NULL,
    comment text NOT NULL,
    entered_by character varying(64) NOT NULL,
    entered_at timestamp with time zone NOT NULL,
    status character varying(16) NOT NULL,
    amendment_reason text NOT NULL,
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    CONSTRAINT fos_lab_report_status_check CHECK (((status)::text = ANY ((ARRAY['preliminary'::character varying, 'verified'::character varying])::text[]))),
    CONSTRAINT fos_lab_report_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_lab_result (
    order_id character varying(64) NOT NULL,
    specimen_id character varying(64) NOT NULL,
    report_id character varying(64) NOT NULL,
    revision integer NOT NULL,
    status character varying(16) NOT NULL,
    "values" json NOT NULL,
    comment text NOT NULL,
    critical boolean NOT NULL,
    entered_by character varying(64) NOT NULL,
    verified_by character varying(64) NOT NULL,
    verifier_name text NOT NULL,
    self_verified boolean NOT NULL,
    amendment_reason text NOT NULL,
    verified_at timestamp with time zone NOT NULL,
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    CONSTRAINT fos_lab_result_check CHECK ((((revision = 1) AND ((status)::text = 'final'::text) AND (amendment_reason = ''::text)) OR ((revision > 1) AND ((status)::text = 'amended'::text) AND (length(amendment_reason) > 0)))),
    CONSTRAINT fos_lab_result_version_check CHECK ((version = 1))
);

CREATE TABLE public.fos_medication (
    dose text NOT NULL,
    route text NOT NULL,
    frequency text NOT NULL,
    root_id character varying(64) NOT NULL,
    revision integer NOT NULL,
    label text NOT NULL,
    status character varying(32) NOT NULL,
    certainty character varying(32) NOT NULL,
    effective_at timestamp with time zone NOT NULL,
    amends_id character varying(64),
    correction_reason text NOT NULL,
    code_system text,
    code text,
    code_version text,
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    performer_id character varying(64) NOT NULL,
    performer_role character varying(32) NOT NULL,
    performer_name text NOT NULL,
    source character varying(32) NOT NULL,
    source_detail text NOT NULL,
    recorded_at timestamp with time zone NOT NULL,
    CONSTRAINT fos_medication_certainty_check CHECK (((certainty)::text = ANY ((ARRAY['unconfirmed'::character varying, 'confirmed'::character varying, 'refuted'::character varying])::text[]))),
    CONSTRAINT fos_medication_check CHECK ((((revision = 1) AND ((root_id)::text = (id)::text) AND (amends_id IS NULL) AND (correction_reason = ''::text)) OR ((revision > 1) AND (amends_id IS NOT NULL) AND (length(correction_reason) > 0)))),
    CONSTRAINT fos_medication_check1 CHECK ((((status)::text <> 'entered_in_error'::text) OR (amends_id IS NOT NULL))),
    CONSTRAINT fos_medication_check2 CHECK ((((code_system IS NULL) AND (code IS NULL) AND (code_version IS NULL)) OR ((code_system IS NOT NULL) AND (code IS NOT NULL) AND (code_version IS NOT NULL)))),
    CONSTRAINT fos_medication_performer_role_check CHECK (((performer_role)::text = ANY ((ARRAY['nurse'::character varying, 'clinician'::character varying])::text[]))),
    CONSTRAINT fos_medication_source_check CHECK (((source)::text = ANY ((ARRAY['patient'::character varying, 'caregiver'::character varying, 'document'::character varying, 'clinician'::character varying])::text[]))),
    CONSTRAINT fos_medication_status_check CHECK (((status)::text = ANY ((ARRAY['taking'::character varying, 'not_taking'::character varying, 'stopped'::character varying, 'unknown'::character varying, 'entered_in_error'::character varying])::text[]))),
    CONSTRAINT fos_medication_version_check CHECK ((version = 1))
);

CREATE TABLE public.fos_membership (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    subject character varying(64) NOT NULL,
    role text NOT NULL,
    service text NOT NULL,
    active boolean NOT NULL,
    on_duty boolean NOT NULL,
    practitioner_id character varying(64),
    credential_reference text,
    credential_version text,
    eligible_until timestamp with time zone,
    privileges json NOT NULL,
    display_name text DEFAULT ''::text NOT NULL,
    status character varying(32) DEFAULT 'active'::character varying NOT NULL,
    invitation_expires_at timestamp with time zone,
    invited_by character varying(64),
    accepted_at timestamp with time zone,
    duty_until timestamp with time zone,
    credential_status character varying(32) DEFAULT 'legacy'::character varying NOT NULL,
    credential_sequence integer DEFAULT 0 NOT NULL,
    credential_actions json DEFAULT '[]'::json NOT NULL,
    status_reason text DEFAULT ''::text NOT NULL,
    CONSTRAINT fos_membership_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_notification (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    recipient_id character varying(64) NOT NULL,
    category character varying(32) NOT NULL,
    service character varying(64) NOT NULL,
    reference_kind character varying(32) NOT NULL,
    reference_id character varying(64) NOT NULL,
    created_at timestamp with time zone NOT NULL,
    read_at timestamp with time zone,
    CONSTRAINT fos_notification_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_observation (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    concept text NOT NULL,
    value text NOT NULL,
    unit text NOT NULL,
    effective_at timestamp with time zone NOT NULL,
    performer_id character varying(64) NOT NULL,
    recorded_at timestamp with time zone NOT NULL,
    status text NOT NULL,
    amends_id character varying(64),
    CONSTRAINT fos_observation_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_order (
    category character varying(32) NOT NULL,
    test_name text NOT NULL,
    priority character varying(16) NOT NULL,
    clinical_note text NOT NULL,
    specimen_type text NOT NULL,
    performing_service character varying(64) NOT NULL,
    requester_id character varying(64) NOT NULL,
    requester_service character varying(64) NOT NULL,
    owner_id character varying(64) NOT NULL,
    encounter_id character varying(64),
    code_system text,
    code text,
    code_version text,
    status character varying(16) NOT NULL,
    requested_at timestamp with time zone NOT NULL,
    ended_at timestamp with time zone,
    ended_by character varying(64),
    ended_reason text NOT NULL,
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    CONSTRAINT fos_order_category_check CHECK (((category)::text = 'laboratory'::text)),
    CONSTRAINT fos_order_check CHECK ((((status)::text = 'cancelled'::text) = (ended_at IS NOT NULL))),
    CONSTRAINT fos_order_check1 CHECK ((((code_system IS NULL) AND (code IS NULL) AND (code_version IS NULL)) OR ((code_system IS NOT NULL) AND (code IS NOT NULL) AND (code_version IS NOT NULL)))),
    CONSTRAINT fos_order_priority_check CHECK (((priority)::text = ANY ((ARRAY['routine'::character varying, 'urgent'::character varying, 'stat'::character varying])::text[]))),
    CONSTRAINT fos_order_status_check CHECK (((status)::text = ANY ((ARRAY['requested'::character varying, 'collected'::character varying, 'in_progress'::character varying, 'reported'::character varying, 'cancelled'::character varying])::text[]))),
    CONSTRAINT fos_order_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_outbox (
    id character varying(64) NOT NULL,
    envelope json NOT NULL,
    created_at timestamp with time zone NOT NULL,
    next_attempt_at timestamp with time zone NOT NULL,
    lease_token character varying(64),
    leased_until timestamp with time zone,
    published_at timestamp with time zone,
    attempts integer NOT NULL
);

CREATE TABLE public.fos_patient (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    mrn character varying(64) NOT NULL,
    display_name text NOT NULL,
    date_of_birth text,
    identity_certainty text NOT NULL,
    chart_revision integer NOT NULL,
    sex character varying(16) DEFAULT 'unknown'::character varying NOT NULL,
    name_key text DEFAULT ''::text NOT NULL,
    record_status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    duplicate_of character varying(64),
    CONSTRAINT ck_fos_patient_record_status CHECK (((((record_status)::text = 'active'::text) AND (duplicate_of IS NULL)) OR (((record_status)::text = 'duplicate'::text) AND (duplicate_of IS NOT NULL) AND ((duplicate_of)::text <> (id)::text)))),
    CONSTRAINT fos_patient_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_patient_identifier (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    system character varying(32) NOT NULL,
    value text NOT NULL,
    normalized character varying(128) NOT NULL,
    recorded_by character varying(64) NOT NULL,
    recorded_at timestamp with time zone NOT NULL,
    status character varying(16) NOT NULL,
    retired_by character varying(64),
    retired_at timestamp with time zone,
    retired_reason text NOT NULL,
    CONSTRAINT fos_patient_identifier_check CHECK (((((status)::text = 'active'::text) AND (retired_by IS NULL) AND (retired_at IS NULL) AND (retired_reason = ''::text)) OR (((status)::text = 'retired'::text) AND (retired_by IS NOT NULL) AND (retired_at IS NOT NULL) AND (length(retired_reason) > 0)))),
    CONSTRAINT fos_patient_identifier_system_check CHECK (((system)::text = ANY ((ARRAY['national_id'::character varying, 'health_insurance'::character varying, 'external_mrn'::character varying, 'phone'::character varying])::text[]))),
    CONSTRAINT fos_patient_identifier_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_patient_link (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    code_hash character varying(64) NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    requested_by character varying(64) NOT NULL,
    requested_at timestamp with time zone NOT NULL,
    status character varying(16) NOT NULL,
    medapp_subject character varying(64),
    confirmed_at timestamp with time zone,
    ended_at timestamp with time zone,
    ended_by character varying(64),
    ended_reason text NOT NULL,
    CONSTRAINT fos_patient_link_check CHECK (((((status)::text = 'pending'::text) = ((confirmed_at IS NULL) AND (ended_at IS NULL))) OR ((status)::text = 'ended'::text))),
    CONSTRAINT fos_patient_link_check1 CHECK ((((status)::text <> 'active'::text) OR (medapp_subject IS NOT NULL))),
    CONSTRAINT fos_patient_link_check2 CHECK ((((status)::text = 'ended'::text) = (ended_at IS NOT NULL))),
    CONSTRAINT fos_patient_link_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'active'::character varying, 'ended'::character varying])::text[]))),
    CONSTRAINT fos_patient_link_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_prescription (
    prescriber_id character varying(64) NOT NULL,
    items json NOT NULL,
    valid_until character varying(10) NOT NULL,
    repeats_allowed integer NOT NULL,
    note text NOT NULL,
    encounter_id character varying(64),
    replaces_id character varying(64),
    status character varying(16) NOT NULL,
    created_at timestamp with time zone NOT NULL,
    ended_at timestamp with time zone,
    ended_by character varying(64),
    ended_reason text NOT NULL,
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    CONSTRAINT fos_prescription_check CHECK ((((status)::text = ANY ((ARRAY['cancelled'::character varying, 'replaced'::character varying])::text[])) = (ended_at IS NOT NULL))),
    CONSTRAINT fos_prescription_repeats_allowed_check CHECK (((repeats_allowed >= 0) AND (repeats_allowed <= 11))),
    CONSTRAINT fos_prescription_status_check CHECK (((status)::text = ANY ((ARRAY['draft'::character varying, 'issued'::character varying, 'cancelled'::character varying, 'replaced'::character varying])::text[]))),
    CONSTRAINT fos_prescription_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_prescription_intent (
    prescription_id character varying(64) NOT NULL,
    author_id character varying(64) NOT NULL,
    challenge text NOT NULL,
    payload_hash character varying(64) NOT NULL,
    prescription_version integer NOT NULL,
    chart_revision integer NOT NULL,
    scope_id character varying(64) NOT NULL,
    scope_version integer NOT NULL,
    membership_version integer NOT NULL,
    signing_key_id character varying(64) NOT NULL,
    signing_scheme text NOT NULL,
    signing_approval_reference text NOT NULL,
    safety json NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    status character varying(16) NOT NULL,
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    CONSTRAINT fos_prescription_intent_status_check CHECK (((status)::text = ANY ((ARRAY['frozen'::character varying, 'consumed'::character varying])::text[]))),
    CONSTRAINT fos_prescription_intent_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_receipt (
    id character varying(64) NOT NULL,
    authority_id character varying(64) NOT NULL,
    actor character varying(64) NOT NULL,
    membership_id character varying(64) NOT NULL,
    facility_id character varying(64) NOT NULL,
    action character varying(64) NOT NULL,
    key character varying(128) NOT NULL,
    payload_hash character varying(64) NOT NULL,
    patient_id character varying(64),
    response json NOT NULL,
    created_at timestamp with time zone NOT NULL
);

CREATE TABLE public.fos_result_review (
    order_id character varying(64) NOT NULL,
    result_id character varying(64) NOT NULL,
    result_revision integer NOT NULL,
    critical boolean NOT NULL,
    owner_id character varying(64) NOT NULL,
    service character varying(64) NOT NULL,
    status character varying(16) NOT NULL,
    created_at timestamp with time zone NOT NULL,
    acknowledged_by character varying(64),
    acknowledged_at timestamp with time zone,
    resolved_by character varying(64),
    resolved_at timestamp with time zone,
    outcome character varying(16) NOT NULL,
    resolution text NOT NULL,
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    CONSTRAINT fos_result_review_check CHECK ((((status)::text <> 'resolved'::text) OR ((resolved_at IS NOT NULL) AND ((outcome)::text <> ''::text) AND (length(resolution) > 0)))),
    CONSTRAINT fos_result_review_outcome_check CHECK (((outcome)::text = ANY ((ARRAY[''::character varying, 'action_taken'::character varying, 'no_action'::character varying])::text[]))),
    CONSTRAINT fos_result_review_status_check CHECK (((status)::text = ANY ((ARRAY['open'::character varying, 'acknowledged'::character varying, 'resolved'::character varying, 'superseded'::character varying])::text[]))),
    CONSTRAINT fos_result_review_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_scope (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    service text NOT NULL,
    holder_id character varying(64) NOT NULL,
    started_at timestamp with time zone NOT NULL,
    ended_at timestamp with time zone,
    CONSTRAINT fos_scope_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_service (
    code character varying(64) NOT NULL,
    display_name text NOT NULL,
    unit_id character varying(64) NOT NULL,
    active boolean NOT NULL,
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    waiting_limits json DEFAULT '{}'::json NOT NULL,
    queue_capacity integer,
    clinician_capacity integer,
    escalation_lead_id character varying(64),
    escalation_after_minutes integer,
    result_limit_minutes integer
);

CREATE TABLE public.fos_sign_intent (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    draft_id character varying(64) NOT NULL,
    author_id character varying(64) NOT NULL,
    challenge text NOT NULL,
    payload_hash text NOT NULL,
    draft_version integer NOT NULL,
    chart_revision integer NOT NULL,
    scope_id character varying(64) NOT NULL,
    scope_version integer NOT NULL,
    membership_version integer NOT NULL,
    signing_key_id character varying(64) NOT NULL,
    signing_scheme text NOT NULL,
    signing_approval_reference text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    status text NOT NULL,
    CONSTRAINT fos_sign_intent_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_signed_note (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    encounter_id character varying(64) NOT NULL,
    draft_id character varying(64) NOT NULL,
    intent_id character varying(64) NOT NULL,
    author_id character varying(64) NOT NULL,
    content text NOT NULL,
    payload_hash text NOT NULL,
    signature text NOT NULL,
    signing_key_id character varying(64) NOT NULL,
    signing_scheme text NOT NULL,
    signing_approval_reference text NOT NULL,
    signed_at timestamp with time zone NOT NULL,
    amends_id character varying(64),
    CONSTRAINT fos_signed_note_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_specimen (
    order_id character varying(64) NOT NULL,
    specimen_type text NOT NULL,
    accession character varying(32) NOT NULL,
    collected_by character varying(64) NOT NULL,
    collected_at timestamp with time zone NOT NULL,
    status character varying(16) NOT NULL,
    received_by character varying(64),
    received_at timestamp with time zone,
    rejected_by character varying(64),
    rejected_at timestamp with time zone,
    rejected_reason text NOT NULL,
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    CONSTRAINT fos_specimen_check CHECK ((((status)::text = 'rejected'::text) = (rejected_at IS NOT NULL))),
    CONSTRAINT fos_specimen_status_check CHECK (((status)::text = ANY ((ARRAY['collected'::character varying, 'received'::character varying, 'rejected'::character varying])::text[]))),
    CONSTRAINT fos_specimen_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_task (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    owner_id character varying(64) NOT NULL,
    service text NOT NULL,
    title text NOT NULL,
    due_at timestamp with time zone NOT NULL,
    required boolean NOT NULL,
    status text NOT NULL,
    completion_evidence text,
    completed_at timestamp with time zone,
    CONSTRAINT fos_task_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_triage (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    revision integer NOT NULL,
    chief_complaint text NOT NULL,
    duration text NOT NULL,
    acuity character varying(16) NOT NULL,
    acuity_reason text NOT NULL,
    consciousness character varying(16) NOT NULL,
    pain_score integer,
    red_flags text NOT NULL,
    population_note text NOT NULL,
    performer_id character varying(64) NOT NULL,
    performer_role character varying(32) NOT NULL,
    performer_name text NOT NULL,
    recorded_at timestamp with time zone NOT NULL,
    CONSTRAINT fos_triage_acuity_check CHECK (((acuity)::text = ANY ((ARRAY['emergency'::character varying, 'very_urgent'::character varying, 'urgent'::character varying, 'routine'::character varying])::text[]))),
    CONSTRAINT fos_triage_check CHECK (((revision > 0) AND ((revision = 1) OR (length(acuity_reason) > 0)))),
    CONSTRAINT fos_triage_consciousness_check CHECK (((consciousness)::text = ANY ((ARRAY['alert'::character varying, 'voice'::character varying, 'pain'::character varying, 'unresponsive'::character varying])::text[]))),
    CONSTRAINT fos_triage_pain_score_check CHECK (((pain_score IS NULL) OR ((pain_score >= 0) AND (pain_score <= 10)))),
    CONSTRAINT fos_triage_performer_role_check CHECK (((performer_role)::text = ANY ((ARRAY['nurse'::character varying, 'clinician'::character varying])::text[]))),
    CONSTRAINT fos_triage_version_check CHECK ((version = 1))
);

CREATE TABLE public.fos_unit (
    code character varying(64) NOT NULL,
    display_name text NOT NULL,
    active boolean NOT NULL,
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL
);

CREATE TABLE public.fos_visit (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    service text NOT NULL,
    reason text NOT NULL,
    status text NOT NULL,
    registered_at timestamp with time zone NOT NULL,
    disposition text,
    arrival_mode character varying(16) DEFAULT 'walk_in'::character varying NOT NULL,
    acuity character varying(16),
    queue_priority integer DEFAULT 2 NOT NULL,
    triaged_at timestamp with time zone,
    capacity_override text DEFAULT ''::text NOT NULL,
    CONSTRAINT fos_visit_version_check CHECK ((version > 0))
);

CREATE TABLE public.fos_visit_route (
    id character varying(64) NOT NULL,
    version integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    patient_id character varying(64) NOT NULL,
    visit_id character varying(64) NOT NULL,
    from_service character varying(64) NOT NULL,
    to_service character varying(64) NOT NULL,
    reason text NOT NULL,
    capacity_override text NOT NULL,
    routed_by character varying(64) NOT NULL,
    routed_at timestamp with time zone NOT NULL,
    CONSTRAINT fos_visit_route_check CHECK (((from_service)::text <> (to_service)::text)),
    CONSTRAINT fos_visit_route_version_check CHECK ((version = 1))
);

ALTER TABLE ONLY public.alembic_version
    ADD CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num);

ALTER TABLE ONLY public.erasure_fences
    ADD CONSTRAINT erasure_fences_pkey PRIMARY KEY (subject_id);

ALTER TABLE ONLY public.fos_allergy
    ADD CONSTRAINT fos_allergy_amends_id_key UNIQUE (amends_id);

ALTER TABLE ONLY public.fos_allergy
    ADD CONSTRAINT fos_allergy_id_patient_id_facility_id_key UNIQUE (id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_allergy
    ADD CONSTRAINT fos_allergy_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_allergy
    ADD CONSTRAINT fos_allergy_root_id_revision_key UNIQUE (root_id, revision);

ALTER TABLE ONLY public.fos_appointment
    ADD CONSTRAINT fos_appointment_id_patient_id_facility_id_key UNIQUE (id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_appointment
    ADD CONSTRAINT fos_appointment_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_audit
    ADD CONSTRAINT fos_audit_operation_id_key UNIQUE (operation_id);

ALTER TABLE ONLY public.fos_audit
    ADD CONSTRAINT fos_audit_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_authority
    ADD CONSTRAINT fos_authority_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_chart_review
    ADD CONSTRAINT fos_chart_review_id_patient_id_facility_id_key UNIQUE (id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_chart_review
    ADD CONSTRAINT fos_chart_review_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_clinic_session
    ADD CONSTRAINT fos_clinic_session_id_facility_id_key UNIQUE (id, facility_id);

ALTER TABLE ONLY public.fos_clinic_session
    ADD CONSTRAINT fos_clinic_session_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_condition
    ADD CONSTRAINT fos_condition_amends_id_key UNIQUE (amends_id);

ALTER TABLE ONLY public.fos_condition
    ADD CONSTRAINT fos_condition_id_patient_id_facility_id_key UNIQUE (id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_condition
    ADD CONSTRAINT fos_condition_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_condition
    ADD CONSTRAINT fos_condition_root_id_revision_key UNIQUE (root_id, revision);

ALTER TABLE ONLY public.fos_coverage_case
    ADD CONSTRAINT fos_coverage_case_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_credential_review
    ADD CONSTRAINT fos_credential_review_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_demographic_change
    ADD CONSTRAINT fos_demographic_change_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_draft
    ADD CONSTRAINT fos_draft_id_facility_id_key UNIQUE (id, facility_id);

ALTER TABLE ONLY public.fos_draft
    ADD CONSTRAINT fos_draft_id_visit_id_patient_id_facility_id_key UNIQUE (id, visit_id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_draft
    ADD CONSTRAINT fos_draft_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_encounter
    ADD CONSTRAINT fos_encounter_id_facility_id_key UNIQUE (id, facility_id);

ALTER TABLE ONLY public.fos_encounter
    ADD CONSTRAINT fos_encounter_id_visit_id_patient_id_facility_id_key UNIQUE (id, visit_id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_encounter
    ADD CONSTRAINT fos_encounter_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_escalation
    ADD CONSTRAINT fos_escalation_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_escalation
    ADD CONSTRAINT fos_escalation_subject_kind_subject_id_key UNIQUE (subject_kind, subject_id);

ALTER TABLE ONLY public.fos_facility
    ADD CONSTRAINT fos_facility_facility_id_key UNIQUE (facility_id);

ALTER TABLE ONLY public.fos_facility
    ADD CONSTRAINT fos_facility_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_handoff
    ADD CONSTRAINT fos_handoff_id_facility_id_key UNIQUE (id, facility_id);

ALTER TABLE ONLY public.fos_handoff
    ADD CONSTRAINT fos_handoff_id_visit_id_patient_id_facility_id_key UNIQUE (id, visit_id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_handoff
    ADD CONSTRAINT fos_handoff_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_heartbeat
    ADD CONSTRAINT fos_heartbeat_pkey PRIMARY KEY (component);

ALTER TABLE ONLY public.fos_history
    ADD CONSTRAINT fos_history_amends_id_key UNIQUE (amends_id);

ALTER TABLE ONLY public.fos_history
    ADD CONSTRAINT fos_history_id_patient_id_facility_id_key UNIQUE (id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_history
    ADD CONSTRAINT fos_history_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_history
    ADD CONSTRAINT fos_history_root_id_revision_key UNIQUE (root_id, revision);

ALTER TABLE ONLY public.fos_identity_review
    ADD CONSTRAINT fos_identity_review_patient_id_candidate_id_key UNIQUE (patient_id, candidate_id);

ALTER TABLE ONLY public.fos_identity_review
    ADD CONSTRAINT fos_identity_review_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_issued_prescription
    ADD CONSTRAINT fos_issued_prescription_intent_id_key UNIQUE (intent_id);

ALTER TABLE ONLY public.fos_issued_prescription
    ADD CONSTRAINT fos_issued_prescription_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_issued_prescription
    ADD CONSTRAINT fos_issued_prescription_prescription_id_key UNIQUE (prescription_id);

ALTER TABLE ONLY public.fos_lab_report
    ADD CONSTRAINT fos_lab_report_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_lab_result
    ADD CONSTRAINT fos_lab_result_id_patient_id_facility_id_key UNIQUE (id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_lab_result
    ADD CONSTRAINT fos_lab_result_order_id_revision_key UNIQUE (order_id, revision);

ALTER TABLE ONLY public.fos_lab_result
    ADD CONSTRAINT fos_lab_result_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_lab_result
    ADD CONSTRAINT fos_lab_result_report_id_key UNIQUE (report_id);

ALTER TABLE ONLY public.fos_medication
    ADD CONSTRAINT fos_medication_amends_id_key UNIQUE (amends_id);

ALTER TABLE ONLY public.fos_medication
    ADD CONSTRAINT fos_medication_id_patient_id_facility_id_key UNIQUE (id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_medication
    ADD CONSTRAINT fos_medication_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_medication
    ADD CONSTRAINT fos_medication_root_id_revision_key UNIQUE (root_id, revision);

ALTER TABLE ONLY public.fos_membership
    ADD CONSTRAINT fos_membership_facility_id_subject_role_service_key UNIQUE (facility_id, subject, role, service);

ALTER TABLE ONLY public.fos_membership
    ADD CONSTRAINT fos_membership_id_facility_id_key UNIQUE (id, facility_id);

ALTER TABLE ONLY public.fos_membership
    ADD CONSTRAINT fos_membership_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_notification
    ADD CONSTRAINT fos_notification_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_notification
    ADD CONSTRAINT fos_notification_recipient_id_category_reference_id_key UNIQUE (recipient_id, category, reference_id);

ALTER TABLE ONLY public.fos_observation
    ADD CONSTRAINT fos_observation_id_facility_id_key UNIQUE (id, facility_id);

ALTER TABLE ONLY public.fos_observation
    ADD CONSTRAINT fos_observation_id_visit_id_patient_id_facility_id_key UNIQUE (id, visit_id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_observation
    ADD CONSTRAINT fos_observation_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_order
    ADD CONSTRAINT fos_order_id_patient_id_facility_id_key UNIQUE (id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_order
    ADD CONSTRAINT fos_order_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_outbox
    ADD CONSTRAINT fos_outbox_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_patient
    ADD CONSTRAINT fos_patient_facility_id_mrn_key UNIQUE (facility_id, mrn);

ALTER TABLE ONLY public.fos_patient
    ADD CONSTRAINT fos_patient_id_facility_id_key UNIQUE (id, facility_id);

ALTER TABLE ONLY public.fos_patient_identifier
    ADD CONSTRAINT fos_patient_identifier_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_patient_link
    ADD CONSTRAINT fos_patient_link_code_hash_key UNIQUE (code_hash);

ALTER TABLE ONLY public.fos_patient_link
    ADD CONSTRAINT fos_patient_link_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_patient
    ADD CONSTRAINT fos_patient_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_prescription
    ADD CONSTRAINT fos_prescription_id_patient_id_facility_id_key UNIQUE (id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_prescription_intent
    ADD CONSTRAINT fos_prescription_intent_id_patient_id_facility_id_key UNIQUE (id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_prescription_intent
    ADD CONSTRAINT fos_prescription_intent_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_prescription
    ADD CONSTRAINT fos_prescription_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_receipt
    ADD CONSTRAINT fos_receipt_authority_id_actor_action_key_key UNIQUE (authority_id, actor, action, key);

ALTER TABLE ONLY public.fos_receipt
    ADD CONSTRAINT fos_receipt_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_result_review
    ADD CONSTRAINT fos_result_review_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_result_review
    ADD CONSTRAINT fos_result_review_result_id_key UNIQUE (result_id);

ALTER TABLE ONLY public.fos_scope
    ADD CONSTRAINT fos_scope_id_facility_id_key UNIQUE (id, facility_id);

ALTER TABLE ONLY public.fos_scope
    ADD CONSTRAINT fos_scope_id_visit_id_patient_id_facility_id_key UNIQUE (id, visit_id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_scope
    ADD CONSTRAINT fos_scope_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_service
    ADD CONSTRAINT fos_service_facility_id_code_key UNIQUE (facility_id, code);

ALTER TABLE ONLY public.fos_service
    ADD CONSTRAINT fos_service_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_sign_intent
    ADD CONSTRAINT fos_sign_intent_id_facility_id_key UNIQUE (id, facility_id);

ALTER TABLE ONLY public.fos_sign_intent
    ADD CONSTRAINT fos_sign_intent_id_visit_id_patient_id_facility_id_key UNIQUE (id, visit_id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_sign_intent
    ADD CONSTRAINT fos_sign_intent_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_signed_note
    ADD CONSTRAINT fos_signed_note_draft_id_key UNIQUE (draft_id);

ALTER TABLE ONLY public.fos_signed_note
    ADD CONSTRAINT fos_signed_note_id_facility_id_key UNIQUE (id, facility_id);

ALTER TABLE ONLY public.fos_signed_note
    ADD CONSTRAINT fos_signed_note_id_visit_id_patient_id_facility_id_key UNIQUE (id, visit_id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_signed_note
    ADD CONSTRAINT fos_signed_note_intent_id_key UNIQUE (intent_id);

ALTER TABLE ONLY public.fos_signed_note
    ADD CONSTRAINT fos_signed_note_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_specimen
    ADD CONSTRAINT fos_specimen_facility_id_accession_key UNIQUE (facility_id, accession);

ALTER TABLE ONLY public.fos_specimen
    ADD CONSTRAINT fos_specimen_id_order_id_facility_id_key UNIQUE (id, order_id, facility_id);

ALTER TABLE ONLY public.fos_specimen
    ADD CONSTRAINT fos_specimen_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_task
    ADD CONSTRAINT fos_task_id_facility_id_key UNIQUE (id, facility_id);

ALTER TABLE ONLY public.fos_task
    ADD CONSTRAINT fos_task_id_visit_id_patient_id_facility_id_key UNIQUE (id, visit_id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_task
    ADD CONSTRAINT fos_task_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_triage
    ADD CONSTRAINT fos_triage_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_triage
    ADD CONSTRAINT fos_triage_visit_id_revision_key UNIQUE (visit_id, revision);

ALTER TABLE ONLY public.fos_unit
    ADD CONSTRAINT fos_unit_facility_id_code_key UNIQUE (facility_id, code);

ALTER TABLE ONLY public.fos_unit
    ADD CONSTRAINT fos_unit_id_facility_id_key UNIQUE (id, facility_id);

ALTER TABLE ONLY public.fos_unit
    ADD CONSTRAINT fos_unit_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_visit
    ADD CONSTRAINT fos_visit_id_facility_id_key UNIQUE (id, facility_id);

ALTER TABLE ONLY public.fos_visit
    ADD CONSTRAINT fos_visit_id_patient_id_facility_id_key UNIQUE (id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_visit
    ADD CONSTRAINT fos_visit_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_visit_route
    ADD CONSTRAINT fos_visit_route_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_encounter
    ADD CONSTRAINT uq_fos_encounter_patient_context UNIQUE (id, patient_id, facility_id);

CREATE INDEX ix_fos_allergy_heads ON public.fos_allergy USING btree (facility_id, patient_id, id);

CREATE INDEX ix_fos_appointment_patient ON public.fos_appointment USING btree (facility_id, patient_id, id);

CREATE INDEX ix_fos_appointment_session ON public.fos_appointment USING btree (facility_id, session_id, id);

CREATE INDEX ix_fos_chart_review_latest ON public.fos_chart_review USING btree (facility_id, patient_id, visit_id, section, recorded_at);

CREATE INDEX ix_fos_condition_heads ON public.fos_condition USING btree (facility_id, patient_id, id);

CREATE INDEX ix_fos_coverage_queue ON public.fos_coverage_case USING btree (facility_id, service, status, id);

CREATE INDEX ix_fos_credential_expiry ON public.fos_membership USING btree (eligible_until, id) WHERE (active AND on_duty AND (role = ANY (ARRAY['clinician'::text, 'nurse'::text])));

CREATE INDEX ix_fos_demographic_change_patient ON public.fos_demographic_change USING btree (facility_id, patient_id, changed_at);

CREATE INDEX ix_fos_draft_patient ON public.fos_draft USING btree (facility_id, patient_id, id);

CREATE INDEX ix_fos_duty_expiry ON public.fos_membership USING btree (duty_until, id) WHERE (active AND on_duty AND (duty_until IS NOT NULL));

CREATE INDEX ix_fos_encounter_patient ON public.fos_encounter USING btree (facility_id, patient_id, id);

CREATE INDEX ix_fos_escalation_inbox ON public.fos_escalation USING btree (facility_id, service, status, due_at, id);

CREATE INDEX ix_fos_handoff_patient ON public.fos_handoff USING btree (facility_id, patient_id, id);

CREATE INDEX ix_fos_history_heads ON public.fos_history USING btree (facility_id, patient_id, id);

CREATE INDEX ix_fos_identifier_match ON public.fos_patient_identifier USING btree (facility_id, system, normalized);

CREATE INDEX ix_fos_identifier_patient ON public.fos_patient_identifier USING btree (facility_id, patient_id, id);

CREATE INDEX ix_fos_identity_review_candidate ON public.fos_identity_review USING btree (facility_id, candidate_id);

CREATE INDEX ix_fos_identity_review_queue ON public.fos_identity_review USING btree (facility_id, status, id);

CREATE INDEX ix_fos_issued_prescription_visit ON public.fos_issued_prescription USING btree (facility_id, visit_id, id);

CREATE INDEX ix_fos_lab_report_order ON public.fos_lab_report USING btree (facility_id, order_id, id);

CREATE INDEX ix_fos_lab_result_visit ON public.fos_lab_result USING btree (facility_id, visit_id, id);

CREATE INDEX ix_fos_medication_heads ON public.fos_medication USING btree (facility_id, patient_id, id);

CREATE INDEX ix_fos_membership_facility ON public.fos_membership USING btree (facility_id, id);

CREATE INDEX ix_fos_membership_subject ON public.fos_membership USING btree (subject, facility_id);

CREATE INDEX ix_fos_notification_inbox ON public.fos_notification USING btree (facility_id, recipient_id, created_at, id);

CREATE INDEX ix_fos_observation_patient ON public.fos_observation USING btree (facility_id, patient_id, id);

CREATE INDEX ix_fos_order_owner ON public.fos_order USING btree (facility_id, owner_id, status);

CREATE INDEX ix_fos_order_visit ON public.fos_order USING btree (facility_id, visit_id, id);

CREATE INDEX ix_fos_order_worklist ON public.fos_order USING btree (facility_id, performing_service, status, requested_at, id);

CREATE INDEX ix_fos_outbox_pending ON public.fos_outbox USING btree (next_attempt_at, id) WHERE (published_at IS NULL);

CREATE INDEX ix_fos_patient_link_patient ON public.fos_patient_link USING btree (facility_id, patient_id, id);

CREATE INDEX ix_fos_patient_list ON public.fos_patient USING btree (facility_id, id);

CREATE INDEX ix_fos_patient_name_key ON public.fos_patient USING btree (facility_id, name_key);

CREATE INDEX ix_fos_prescription_intent ON public.fos_prescription_intent USING btree (facility_id, prescription_id, id);

CREATE INDEX ix_fos_prescription_visit ON public.fos_prescription USING btree (facility_id, visit_id, id);

CREATE INDEX ix_fos_result_review_due ON public.fos_result_review USING btree (facility_id, service, status, created_at);

CREATE INDEX ix_fos_result_review_owner ON public.fos_result_review USING btree (facility_id, owner_id, status, id);

CREATE INDEX ix_fos_review_member ON public.fos_credential_review USING btree (facility_id, membership_id, id);

CREATE INDEX ix_fos_scope_patient ON public.fos_scope USING btree (facility_id, patient_id, id);

CREATE INDEX ix_fos_session_schedule ON public.fos_clinic_session USING btree (facility_id, service, starts_at, id);

CREATE INDEX ix_fos_sign_intent_patient ON public.fos_sign_intent USING btree (facility_id, patient_id, id);

CREATE INDEX ix_fos_signed_note_patient ON public.fos_signed_note USING btree (facility_id, patient_id, id);

CREATE INDEX ix_fos_specimen_order ON public.fos_specimen USING btree (facility_id, order_id, id);

CREATE INDEX ix_fos_task_due ON public.fos_task USING btree (due_at, id) WHERE ((status <> 'completed'::text) AND required);

CREATE INDEX ix_fos_task_patient ON public.fos_task USING btree (facility_id, patient_id, id);

CREATE INDEX ix_fos_triage_visit ON public.fos_triage USING btree (facility_id, visit_id, revision);

CREATE INDEX ix_fos_visit_patient ON public.fos_visit USING btree (facility_id, patient_id, id);

CREATE INDEX ix_fos_visit_queue ON public.fos_visit USING btree (facility_id, status, queue_priority, registered_at, id);

CREATE INDEX ix_fos_visit_recent ON public.fos_visit USING btree (facility_id, patient_id, registered_at, id);

CREATE INDEX ix_fos_visit_route_visit ON public.fos_visit_route USING btree (facility_id, visit_id, routed_at);

CREATE UNIQUE INDEX uq_fos_active_scope ON public.fos_scope USING btree (visit_id, service) WHERE (ended_at IS NULL);

CREATE UNIQUE INDEX uq_fos_appointment_open ON public.fos_appointment USING btree (session_id, patient_id) WHERE ((status)::text = 'booked'::text);

CREATE UNIQUE INDEX uq_fos_identifier_active ON public.fos_patient_identifier USING btree (patient_id, system, normalized) WHERE ((status)::text = 'active'::text);

CREATE UNIQUE INDEX uq_fos_lab_report_open ON public.fos_lab_report USING btree (order_id) WHERE ((status)::text = 'preliminary'::text);

CREATE UNIQUE INDEX uq_fos_patient_link_account ON public.fos_patient_link USING btree (facility_id, medapp_subject) WHERE ((status)::text = 'active'::text);

CREATE UNIQUE INDEX uq_fos_patient_link_current ON public.fos_patient_link USING btree (patient_id) WHERE ((status)::text <> 'ended'::text);

CREATE UNIQUE INDEX uq_fos_specimen_usable ON public.fos_specimen USING btree (order_id) WHERE ((status)::text <> 'rejected'::text);

CREATE TRIGGER immutable_evidence BEFORE DELETE OR UPDATE ON public.fos_allergy FOR EACH ROW EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_evidence BEFORE DELETE OR UPDATE ON public.fos_audit FOR EACH ROW EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_evidence BEFORE DELETE OR UPDATE ON public.fos_chart_review FOR EACH ROW EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_evidence BEFORE DELETE OR UPDATE ON public.fos_condition FOR EACH ROW EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_evidence BEFORE DELETE OR UPDATE ON public.fos_credential_review FOR EACH ROW EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_evidence BEFORE DELETE OR UPDATE ON public.fos_demographic_change FOR EACH ROW EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_evidence BEFORE DELETE OR UPDATE ON public.fos_history FOR EACH ROW EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_evidence BEFORE DELETE OR UPDATE ON public.fos_issued_prescription FOR EACH ROW EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_evidence BEFORE DELETE OR UPDATE ON public.fos_lab_result FOR EACH ROW EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_evidence BEFORE DELETE OR UPDATE ON public.fos_medication FOR EACH ROW EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_evidence BEFORE DELETE OR UPDATE ON public.fos_observation FOR EACH ROW EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_evidence BEFORE DELETE OR UPDATE ON public.fos_receipt FOR EACH ROW EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_evidence BEFORE DELETE OR UPDATE ON public.fos_signed_note FOR EACH ROW EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_evidence BEFORE DELETE OR UPDATE ON public.fos_triage FOR EACH ROW EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_evidence BEFORE DELETE OR UPDATE ON public.fos_visit_route FOR EACH ROW EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON public.fos_allergy FOR EACH STATEMENT EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON public.fos_audit FOR EACH STATEMENT EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON public.fos_chart_review FOR EACH STATEMENT EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON public.fos_condition FOR EACH STATEMENT EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON public.fos_credential_review FOR EACH STATEMENT EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON public.fos_demographic_change FOR EACH STATEMENT EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON public.fos_history FOR EACH STATEMENT EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON public.fos_issued_prescription FOR EACH STATEMENT EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON public.fos_lab_result FOR EACH STATEMENT EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON public.fos_medication FOR EACH STATEMENT EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON public.fos_observation FOR EACH STATEMENT EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON public.fos_receipt FOR EACH STATEMENT EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON public.fos_signed_note FOR EACH STATEMENT EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON public.fos_triage FOR EACH STATEMENT EXECUTE FUNCTION public.fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON public.fos_visit_route FOR EACH STATEMENT EXECUTE FUNCTION public.fos_reject_mutation();

ALTER TABLE ONLY public.fos_patient
    ADD CONSTRAINT fk_fos_patient_duplicate_of FOREIGN KEY (duplicate_of, facility_id) REFERENCES public.fos_patient(id, facility_id);

ALTER TABLE ONLY public.fos_allergy
    ADD CONSTRAINT fos_allergy_amends_id_patient_id_facility_id_fkey FOREIGN KEY (amends_id, patient_id, facility_id) REFERENCES public.fos_allergy(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_allergy
    ADD CONSTRAINT fos_allergy_performer_id_facility_id_fkey FOREIGN KEY (performer_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_allergy
    ADD CONSTRAINT fos_allergy_root_id_patient_id_facility_id_fkey FOREIGN KEY (root_id, patient_id, facility_id) REFERENCES public.fos_allergy(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_allergy
    ADD CONSTRAINT fos_allergy_visit_id_patient_id_facility_id_fkey FOREIGN KEY (visit_id, patient_id, facility_id) REFERENCES public.fos_visit(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_appointment
    ADD CONSTRAINT fos_appointment_booked_by_facility_id_fkey FOREIGN KEY (booked_by, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_appointment
    ADD CONSTRAINT fos_appointment_patient_id_facility_id_fkey FOREIGN KEY (patient_id, facility_id) REFERENCES public.fos_patient(id, facility_id);

ALTER TABLE ONLY public.fos_appointment
    ADD CONSTRAINT fos_appointment_reschedule_of_patient_id_facility_id_fkey FOREIGN KEY (reschedule_of, patient_id, facility_id) REFERENCES public.fos_appointment(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_appointment
    ADD CONSTRAINT fos_appointment_session_id_facility_id_fkey FOREIGN KEY (session_id, facility_id) REFERENCES public.fos_clinic_session(id, facility_id);

ALTER TABLE ONLY public.fos_appointment
    ADD CONSTRAINT fos_appointment_visit_id_patient_id_facility_id_fkey FOREIGN KEY (visit_id, patient_id, facility_id) REFERENCES public.fos_visit(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_chart_review
    ADD CONSTRAINT fos_chart_review_performer_id_facility_id_fkey FOREIGN KEY (performer_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_chart_review
    ADD CONSTRAINT fos_chart_review_visit_id_patient_id_facility_id_fkey FOREIGN KEY (visit_id, patient_id, facility_id) REFERENCES public.fos_visit(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_clinic_session
    ADD CONSTRAINT fos_clinic_session_clinician_id_facility_id_fkey FOREIGN KEY (clinician_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_condition
    ADD CONSTRAINT fos_condition_amends_id_patient_id_facility_id_fkey FOREIGN KEY (amends_id, patient_id, facility_id) REFERENCES public.fos_condition(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_condition
    ADD CONSTRAINT fos_condition_encounter_id_patient_id_facility_id_fkey FOREIGN KEY (encounter_id, patient_id, facility_id) REFERENCES public.fos_encounter(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_condition
    ADD CONSTRAINT fos_condition_performer_id_facility_id_fkey FOREIGN KEY (performer_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_condition
    ADD CONSTRAINT fos_condition_root_id_patient_id_facility_id_fkey FOREIGN KEY (root_id, patient_id, facility_id) REFERENCES public.fos_condition(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_condition
    ADD CONSTRAINT fos_condition_visit_id_patient_id_facility_id_fkey FOREIGN KEY (visit_id, patient_id, facility_id) REFERENCES public.fos_visit(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_coverage_case
    ADD CONSTRAINT fos_coverage_case_membership_id_facility_id_fkey FOREIGN KEY (membership_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_credential_review
    ADD CONSTRAINT fos_credential_review_membership_id_facility_id_fkey FOREIGN KEY (membership_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_credential_review
    ADD CONSTRAINT fos_credential_review_reviewer_id_facility_id_fkey FOREIGN KEY (reviewer_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_demographic_change
    ADD CONSTRAINT fos_demographic_change_changed_by_facility_id_fkey FOREIGN KEY (changed_by, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_demographic_change
    ADD CONSTRAINT fos_demographic_change_patient_id_facility_id_fkey FOREIGN KEY (patient_id, facility_id) REFERENCES public.fos_patient(id, facility_id);

ALTER TABLE ONLY public.fos_draft
    ADD CONSTRAINT fos_draft_amends_id_visit_id_patient_id_facility_id_fkey FOREIGN KEY (amends_id, visit_id, patient_id, facility_id) REFERENCES public.fos_signed_note(id, visit_id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_draft
    ADD CONSTRAINT fos_draft_author_id_facility_id_fkey FOREIGN KEY (author_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_draft
    ADD CONSTRAINT fos_draft_encounter_id_visit_id_patient_id_facility_id_fkey FOREIGN KEY (encounter_id, visit_id, patient_id, facility_id) REFERENCES public.fos_encounter(id, visit_id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_draft
    ADD CONSTRAINT fos_draft_patient_id_facility_id_fkey FOREIGN KEY (patient_id, facility_id) REFERENCES public.fos_patient(id, facility_id);

ALTER TABLE ONLY public.fos_draft
    ADD CONSTRAINT fos_draft_visit_id_patient_id_facility_id_fkey FOREIGN KEY (visit_id, patient_id, facility_id) REFERENCES public.fos_visit(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_encounter
    ADD CONSTRAINT fos_encounter_author_id_facility_id_fkey FOREIGN KEY (author_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_encounter
    ADD CONSTRAINT fos_encounter_patient_id_facility_id_fkey FOREIGN KEY (patient_id, facility_id) REFERENCES public.fos_patient(id, facility_id);

ALTER TABLE ONLY public.fos_encounter
    ADD CONSTRAINT fos_encounter_scope_id_visit_id_patient_id_facility_id_fkey FOREIGN KEY (scope_id, visit_id, patient_id, facility_id) REFERENCES public.fos_scope(id, visit_id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_encounter
    ADD CONSTRAINT fos_encounter_visit_id_patient_id_facility_id_fkey FOREIGN KEY (visit_id, patient_id, facility_id) REFERENCES public.fos_visit(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_escalation
    ADD CONSTRAINT fos_escalation_acknowledged_by_facility_id_fkey FOREIGN KEY (acknowledged_by, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_escalation
    ADD CONSTRAINT fos_escalation_visit_id_patient_id_facility_id_fkey FOREIGN KEY (visit_id, patient_id, facility_id) REFERENCES public.fos_visit(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_handoff
    ADD CONSTRAINT fos_handoff_patient_id_facility_id_fkey FOREIGN KEY (patient_id, facility_id) REFERENCES public.fos_patient(id, facility_id);

ALTER TABLE ONLY public.fos_handoff
    ADD CONSTRAINT fos_handoff_receiver_id_facility_id_fkey FOREIGN KEY (receiver_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_handoff
    ADD CONSTRAINT fos_handoff_scope_id_visit_id_patient_id_facility_id_fkey FOREIGN KEY (scope_id, visit_id, patient_id, facility_id) REFERENCES public.fos_scope(id, visit_id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_handoff
    ADD CONSTRAINT fos_handoff_sender_id_facility_id_fkey FOREIGN KEY (sender_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_handoff
    ADD CONSTRAINT fos_handoff_visit_id_patient_id_facility_id_fkey FOREIGN KEY (visit_id, patient_id, facility_id) REFERENCES public.fos_visit(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_history
    ADD CONSTRAINT fos_history_amends_id_patient_id_facility_id_fkey FOREIGN KEY (amends_id, patient_id, facility_id) REFERENCES public.fos_history(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_history
    ADD CONSTRAINT fos_history_performer_id_facility_id_fkey FOREIGN KEY (performer_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_history
    ADD CONSTRAINT fos_history_root_id_patient_id_facility_id_fkey FOREIGN KEY (root_id, patient_id, facility_id) REFERENCES public.fos_history(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_history
    ADD CONSTRAINT fos_history_visit_id_patient_id_facility_id_fkey FOREIGN KEY (visit_id, patient_id, facility_id) REFERENCES public.fos_visit(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_identity_review
    ADD CONSTRAINT fos_identity_review_candidate_id_facility_id_fkey FOREIGN KEY (candidate_id, facility_id) REFERENCES public.fos_patient(id, facility_id);

ALTER TABLE ONLY public.fos_identity_review
    ADD CONSTRAINT fos_identity_review_opened_by_facility_id_fkey FOREIGN KEY (opened_by, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_identity_review
    ADD CONSTRAINT fos_identity_review_patient_id_facility_id_fkey FOREIGN KEY (patient_id, facility_id) REFERENCES public.fos_patient(id, facility_id);

ALTER TABLE ONLY public.fos_issued_prescription
    ADD CONSTRAINT fos_issued_prescription_intent_id_patient_id_facility_id_fkey FOREIGN KEY (intent_id, patient_id, facility_id) REFERENCES public.fos_prescription_intent(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_issued_prescription
    ADD CONSTRAINT fos_issued_prescription_prescriber_id_facility_id_fkey FOREIGN KEY (prescriber_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_issued_prescription
    ADD CONSTRAINT fos_issued_prescription_prescription_id_patient_id_facilit_fkey FOREIGN KEY (prescription_id, patient_id, facility_id) REFERENCES public.fos_prescription(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_lab_report
    ADD CONSTRAINT fos_lab_report_entered_by_facility_id_fkey FOREIGN KEY (entered_by, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_lab_report
    ADD CONSTRAINT fos_lab_report_order_id_patient_id_facility_id_fkey FOREIGN KEY (order_id, patient_id, facility_id) REFERENCES public.fos_order(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_lab_report
    ADD CONSTRAINT fos_lab_report_specimen_id_order_id_facility_id_fkey FOREIGN KEY (specimen_id, order_id, facility_id) REFERENCES public.fos_specimen(id, order_id, facility_id);

ALTER TABLE ONLY public.fos_lab_result
    ADD CONSTRAINT fos_lab_result_order_id_patient_id_facility_id_fkey FOREIGN KEY (order_id, patient_id, facility_id) REFERENCES public.fos_order(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_lab_result
    ADD CONSTRAINT fos_lab_result_specimen_id_order_id_facility_id_fkey FOREIGN KEY (specimen_id, order_id, facility_id) REFERENCES public.fos_specimen(id, order_id, facility_id);

ALTER TABLE ONLY public.fos_lab_result
    ADD CONSTRAINT fos_lab_result_verified_by_facility_id_fkey FOREIGN KEY (verified_by, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_medication
    ADD CONSTRAINT fos_medication_amends_id_patient_id_facility_id_fkey FOREIGN KEY (amends_id, patient_id, facility_id) REFERENCES public.fos_medication(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_medication
    ADD CONSTRAINT fos_medication_performer_id_facility_id_fkey FOREIGN KEY (performer_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_medication
    ADD CONSTRAINT fos_medication_root_id_patient_id_facility_id_fkey FOREIGN KEY (root_id, patient_id, facility_id) REFERENCES public.fos_medication(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_medication
    ADD CONSTRAINT fos_medication_visit_id_patient_id_facility_id_fkey FOREIGN KEY (visit_id, patient_id, facility_id) REFERENCES public.fos_visit(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_notification
    ADD CONSTRAINT fos_notification_recipient_id_facility_id_fkey FOREIGN KEY (recipient_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_observation
    ADD CONSTRAINT fos_observation_amends_id_visit_id_patient_id_facility_id_fkey FOREIGN KEY (amends_id, visit_id, patient_id, facility_id) REFERENCES public.fos_observation(id, visit_id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_observation
    ADD CONSTRAINT fos_observation_patient_id_facility_id_fkey FOREIGN KEY (patient_id, facility_id) REFERENCES public.fos_patient(id, facility_id);

ALTER TABLE ONLY public.fos_observation
    ADD CONSTRAINT fos_observation_performer_id_facility_id_fkey FOREIGN KEY (performer_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_observation
    ADD CONSTRAINT fos_observation_visit_id_patient_id_facility_id_fkey FOREIGN KEY (visit_id, patient_id, facility_id) REFERENCES public.fos_visit(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_order
    ADD CONSTRAINT fos_order_encounter_id_patient_id_facility_id_fkey FOREIGN KEY (encounter_id, patient_id, facility_id) REFERENCES public.fos_encounter(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_order
    ADD CONSTRAINT fos_order_owner_id_facility_id_fkey FOREIGN KEY (owner_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_order
    ADD CONSTRAINT fos_order_requester_id_facility_id_fkey FOREIGN KEY (requester_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_order
    ADD CONSTRAINT fos_order_visit_id_patient_id_facility_id_fkey FOREIGN KEY (visit_id, patient_id, facility_id) REFERENCES public.fos_visit(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_patient_identifier
    ADD CONSTRAINT fos_patient_identifier_patient_id_facility_id_fkey FOREIGN KEY (patient_id, facility_id) REFERENCES public.fos_patient(id, facility_id);

ALTER TABLE ONLY public.fos_patient_identifier
    ADD CONSTRAINT fos_patient_identifier_recorded_by_facility_id_fkey FOREIGN KEY (recorded_by, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_patient_identifier
    ADD CONSTRAINT fos_patient_identifier_retired_by_facility_id_fkey FOREIGN KEY (retired_by, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_patient_link
    ADD CONSTRAINT fos_patient_link_patient_id_facility_id_fkey FOREIGN KEY (patient_id, facility_id) REFERENCES public.fos_patient(id, facility_id);

ALTER TABLE ONLY public.fos_patient_link
    ADD CONSTRAINT fos_patient_link_requested_by_facility_id_fkey FOREIGN KEY (requested_by, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_prescription
    ADD CONSTRAINT fos_prescription_encounter_id_patient_id_facility_id_fkey FOREIGN KEY (encounter_id, patient_id, facility_id) REFERENCES public.fos_encounter(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_prescription_intent
    ADD CONSTRAINT fos_prescription_intent_author_id_facility_id_fkey FOREIGN KEY (author_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_prescription_intent
    ADD CONSTRAINT fos_prescription_intent_prescription_id_patient_id_facilit_fkey FOREIGN KEY (prescription_id, patient_id, facility_id) REFERENCES public.fos_prescription(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_prescription
    ADD CONSTRAINT fos_prescription_prescriber_id_facility_id_fkey FOREIGN KEY (prescriber_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_prescription
    ADD CONSTRAINT fos_prescription_replaces_id_patient_id_facility_id_fkey FOREIGN KEY (replaces_id, patient_id, facility_id) REFERENCES public.fos_prescription(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_prescription
    ADD CONSTRAINT fos_prescription_visit_id_patient_id_facility_id_fkey FOREIGN KEY (visit_id, patient_id, facility_id) REFERENCES public.fos_visit(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_result_review
    ADD CONSTRAINT fos_result_review_owner_id_facility_id_fkey FOREIGN KEY (owner_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_result_review
    ADD CONSTRAINT fos_result_review_result_id_patient_id_facility_id_fkey FOREIGN KEY (result_id, patient_id, facility_id) REFERENCES public.fos_lab_result(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_scope
    ADD CONSTRAINT fos_scope_holder_id_facility_id_fkey FOREIGN KEY (holder_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_scope
    ADD CONSTRAINT fos_scope_patient_id_facility_id_fkey FOREIGN KEY (patient_id, facility_id) REFERENCES public.fos_patient(id, facility_id);

ALTER TABLE ONLY public.fos_scope
    ADD CONSTRAINT fos_scope_visit_id_patient_id_facility_id_fkey FOREIGN KEY (visit_id, patient_id, facility_id) REFERENCES public.fos_visit(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_service
    ADD CONSTRAINT fos_service_unit_id_facility_id_fkey FOREIGN KEY (unit_id, facility_id) REFERENCES public.fos_unit(id, facility_id);

ALTER TABLE ONLY public.fos_sign_intent
    ADD CONSTRAINT fos_sign_intent_author_id_facility_id_fkey FOREIGN KEY (author_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_sign_intent
    ADD CONSTRAINT fos_sign_intent_draft_id_visit_id_patient_id_facility_id_fkey FOREIGN KEY (draft_id, visit_id, patient_id, facility_id) REFERENCES public.fos_draft(id, visit_id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_sign_intent
    ADD CONSTRAINT fos_sign_intent_patient_id_facility_id_fkey FOREIGN KEY (patient_id, facility_id) REFERENCES public.fos_patient(id, facility_id);

ALTER TABLE ONLY public.fos_sign_intent
    ADD CONSTRAINT fos_sign_intent_scope_id_visit_id_patient_id_facility_id_fkey FOREIGN KEY (scope_id, visit_id, patient_id, facility_id) REFERENCES public.fos_scope(id, visit_id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_sign_intent
    ADD CONSTRAINT fos_sign_intent_visit_id_patient_id_facility_id_fkey FOREIGN KEY (visit_id, patient_id, facility_id) REFERENCES public.fos_visit(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_signed_note
    ADD CONSTRAINT fos_signed_note_amends_id_visit_id_patient_id_facility_id_fkey FOREIGN KEY (amends_id, visit_id, patient_id, facility_id) REFERENCES public.fos_signed_note(id, visit_id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_signed_note
    ADD CONSTRAINT fos_signed_note_author_id_facility_id_fkey FOREIGN KEY (author_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_signed_note
    ADD CONSTRAINT fos_signed_note_draft_id_visit_id_patient_id_facility_id_fkey FOREIGN KEY (draft_id, visit_id, patient_id, facility_id) REFERENCES public.fos_draft(id, visit_id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_signed_note
    ADD CONSTRAINT fos_signed_note_encounter_id_visit_id_patient_id_facility__fkey FOREIGN KEY (encounter_id, visit_id, patient_id, facility_id) REFERENCES public.fos_encounter(id, visit_id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_signed_note
    ADD CONSTRAINT fos_signed_note_intent_id_visit_id_patient_id_facility_id_fkey FOREIGN KEY (intent_id, visit_id, patient_id, facility_id) REFERENCES public.fos_sign_intent(id, visit_id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_signed_note
    ADD CONSTRAINT fos_signed_note_patient_id_facility_id_fkey FOREIGN KEY (patient_id, facility_id) REFERENCES public.fos_patient(id, facility_id);

ALTER TABLE ONLY public.fos_signed_note
    ADD CONSTRAINT fos_signed_note_visit_id_patient_id_facility_id_fkey FOREIGN KEY (visit_id, patient_id, facility_id) REFERENCES public.fos_visit(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_specimen
    ADD CONSTRAINT fos_specimen_collected_by_facility_id_fkey FOREIGN KEY (collected_by, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_specimen
    ADD CONSTRAINT fos_specimen_order_id_patient_id_facility_id_fkey FOREIGN KEY (order_id, patient_id, facility_id) REFERENCES public.fos_order(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_task
    ADD CONSTRAINT fos_task_owner_id_facility_id_fkey FOREIGN KEY (owner_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_task
    ADD CONSTRAINT fos_task_patient_id_facility_id_fkey FOREIGN KEY (patient_id, facility_id) REFERENCES public.fos_patient(id, facility_id);

ALTER TABLE ONLY public.fos_task
    ADD CONSTRAINT fos_task_visit_id_patient_id_facility_id_fkey FOREIGN KEY (visit_id, patient_id, facility_id) REFERENCES public.fos_visit(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_triage
    ADD CONSTRAINT fos_triage_performer_id_facility_id_fkey FOREIGN KEY (performer_id, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_triage
    ADD CONSTRAINT fos_triage_visit_id_patient_id_facility_id_fkey FOREIGN KEY (visit_id, patient_id, facility_id) REFERENCES public.fos_visit(id, patient_id, facility_id);

ALTER TABLE ONLY public.fos_visit
    ADD CONSTRAINT fos_visit_patient_id_facility_id_fkey FOREIGN KEY (patient_id, facility_id) REFERENCES public.fos_patient(id, facility_id);

ALTER TABLE ONLY public.fos_visit_route
    ADD CONSTRAINT fos_visit_route_routed_by_facility_id_fkey FOREIGN KEY (routed_by, facility_id) REFERENCES public.fos_membership(id, facility_id);

ALTER TABLE ONLY public.fos_visit_route
    ADD CONSTRAINT fos_visit_route_visit_id_patient_id_facility_id_fkey FOREIGN KEY (visit_id, patient_id, facility_id) REFERENCES public.fos_visit(id, patient_id, facility_id);

INSERT INTO public.alembic_version (version_num) VALUES ('fos_tenant_0013');

-- fos_tenant_0014: explicit service destinations and retained handoff refusals.
-- Historical handoffs were restricted to the scope's own service. No grants change.
ALTER TABLE fos_handoff ADD COLUMN source_service text NOT NULL DEFAULT '';
ALTER TABLE fos_handoff ADD COLUMN target_service text NOT NULL DEFAULT '';
ALTER TABLE fos_handoff ADD COLUMN declined_at timestamptz;
ALTER TABLE fos_handoff ADD COLUMN decision_reason text NOT NULL DEFAULT '';
UPDATE fos_handoff h SET source_service = s.service, target_service = s.service
FROM fos_scope s WHERE s.id = h.scope_id AND s.facility_id = h.facility_id;

UPDATE alembic_version SET version_num = 'fos_tenant_0014' WHERE version_num = 'fos_tenant_0013';
