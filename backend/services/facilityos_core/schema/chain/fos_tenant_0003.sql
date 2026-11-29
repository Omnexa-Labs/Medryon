-- fos_tenant_0003: statements emitted by the frozen Alembic revision of the same name
-- (captured from alembic upgrade on PostgreSQL 16). Frozen: never edit; add a new revision.

ALTER TABLE fos_encounter ADD CONSTRAINT uq_fos_encounter_patient_context UNIQUE (id, patient_id, facility_id);

CREATE TABLE fos_allergy (
    reaction TEXT NOT NULL,
    severity VARCHAR(32) NOT NULL,
    root_id VARCHAR(64) NOT NULL,
    revision INTEGER NOT NULL,
    label TEXT NOT NULL,
    status VARCHAR(32) NOT NULL,
    certainty VARCHAR(32) NOT NULL,
    effective_at TIMESTAMP WITH TIME ZONE NOT NULL,
    amends_id VARCHAR(64),
    correction_reason TEXT NOT NULL,
    code_system TEXT,
    code TEXT,
    code_version TEXT,
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    performer_id VARCHAR(64) NOT NULL,
    performer_role VARCHAR(32) NOT NULL,
    performer_name TEXT NOT NULL,
    source VARCHAR(32) NOT NULL,
    source_detail TEXT NOT NULL,
    recorded_at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (id),
    CHECK (version = 1),
    UNIQUE (id, patient_id, facility_id),
    FOREIGN KEY(visit_id, patient_id, facility_id) REFERENCES fos_visit (id, patient_id, facility_id),
    FOREIGN KEY(performer_id, facility_id) REFERENCES fos_membership (id, facility_id),
    CHECK (performer_role IN ('nurse', 'clinician')),
    CHECK (source IN ('patient', 'caregiver', 'document', 'clinician')),
    UNIQUE (amends_id),
    UNIQUE (root_id, revision),
    FOREIGN KEY(amends_id, patient_id, facility_id) REFERENCES fos_allergy (id, patient_id, facility_id),
    FOREIGN KEY(root_id, patient_id, facility_id) REFERENCES fos_allergy (id, patient_id, facility_id),
    CHECK ((revision = 1 AND root_id = id AND amends_id IS NULL AND correction_reason = '') OR (revision > 1 AND amends_id IS NOT NULL AND length(correction_reason) > 0)),
    CHECK (certainty IN ('unconfirmed', 'confirmed', 'refuted')),
    CHECK (status != 'entered_in_error' OR amends_id IS NOT NULL),
    CHECK ((code_system IS NULL AND code IS NULL AND code_version IS NULL) OR (code_system IS NOT NULL AND code IS NOT NULL AND code_version IS NOT NULL)),
    CHECK (status IN ('active', 'inactive', 'resolved', 'entered_in_error'))
);

CREATE INDEX ix_fos_allergy_heads ON fos_allergy (facility_id, patient_id, id);

CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_allergy FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_allergy FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation();

CREATE TABLE fos_chart_review (
    section VARCHAR(32) NOT NULL,
    decision VARCHAR(32) NOT NULL,
    facts_hash VARCHAR(64) NOT NULL,
    fact_ids JSON NOT NULL,
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    performer_id VARCHAR(64) NOT NULL,
    performer_role VARCHAR(32) NOT NULL,
    performer_name TEXT NOT NULL,
    source VARCHAR(32) NOT NULL,
    source_detail TEXT NOT NULL,
    recorded_at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (id),
    CHECK (version = 1),
    UNIQUE (id, patient_id, facility_id),
    FOREIGN KEY(visit_id, patient_id, facility_id) REFERENCES fos_visit (id, patient_id, facility_id),
    FOREIGN KEY(performer_id, facility_id) REFERENCES fos_membership (id, facility_id),
    CHECK (performer_role IN ('nurse', 'clinician')),
    CHECK (source IN ('patient', 'caregiver', 'document', 'clinician')),
    CHECK (section IN ('allergy', 'medication', 'history', 'condition')),
    CHECK (decision IN ('reviewed', 'none_reported', 'unable_to_review'))
);

CREATE INDEX ix_fos_chart_review_latest ON fos_chart_review (facility_id, patient_id, visit_id, section, recorded_at);

CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_chart_review FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_chart_review FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation();

CREATE TABLE fos_condition (
    classification VARCHAR(32) NOT NULL,
    encounter_id VARCHAR(64),
    root_id VARCHAR(64) NOT NULL,
    revision INTEGER NOT NULL,
    label TEXT NOT NULL,
    status VARCHAR(32) NOT NULL,
    certainty VARCHAR(32) NOT NULL,
    effective_at TIMESTAMP WITH TIME ZONE NOT NULL,
    amends_id VARCHAR(64),
    correction_reason TEXT NOT NULL,
    code_system TEXT,
    code TEXT,
    code_version TEXT,
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    performer_id VARCHAR(64) NOT NULL,
    performer_role VARCHAR(32) NOT NULL,
    performer_name TEXT NOT NULL,
    source VARCHAR(32) NOT NULL,
    source_detail TEXT NOT NULL,
    recorded_at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(encounter_id, patient_id, facility_id) REFERENCES fos_encounter (id, patient_id, facility_id),
    CHECK ((classification = 'problem' AND encounter_id IS NULL) OR (classification = 'encounter_diagnosis' AND encounter_id IS NOT NULL)),
    CHECK (version = 1),
    UNIQUE (id, patient_id, facility_id),
    FOREIGN KEY(visit_id, patient_id, facility_id) REFERENCES fos_visit (id, patient_id, facility_id),
    FOREIGN KEY(performer_id, facility_id) REFERENCES fos_membership (id, facility_id),
    CHECK (performer_role IN ('nurse', 'clinician')),
    CHECK (source IN ('patient', 'caregiver', 'document', 'clinician')),
    UNIQUE (amends_id),
    UNIQUE (root_id, revision),
    FOREIGN KEY(amends_id, patient_id, facility_id) REFERENCES fos_condition (id, patient_id, facility_id),
    FOREIGN KEY(root_id, patient_id, facility_id) REFERENCES fos_condition (id, patient_id, facility_id),
    CHECK ((revision = 1 AND root_id = id AND amends_id IS NULL AND correction_reason = '') OR (revision > 1 AND amends_id IS NOT NULL AND length(correction_reason) > 0)),
    CHECK (certainty IN ('unconfirmed', 'confirmed', 'refuted')),
    CHECK (status != 'entered_in_error' OR amends_id IS NOT NULL),
    CHECK ((code_system IS NULL AND code IS NULL AND code_version IS NULL) OR (code_system IS NOT NULL AND code IS NOT NULL AND code_version IS NOT NULL)),
    CHECK (status IN ('active', 'inactive', 'resolved', 'entered_in_error'))
);

CREATE INDEX ix_fos_condition_heads ON fos_condition (facility_id, patient_id, id);

CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_condition FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_condition FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation();

CREATE TABLE fos_history (
    category VARCHAR(32) NOT NULL,
    detail TEXT NOT NULL,
    root_id VARCHAR(64) NOT NULL,
    revision INTEGER NOT NULL,
    label TEXT NOT NULL,
    status VARCHAR(32) NOT NULL,
    certainty VARCHAR(32) NOT NULL,
    effective_at TIMESTAMP WITH TIME ZONE NOT NULL,
    amends_id VARCHAR(64),
    correction_reason TEXT NOT NULL,
    code_system TEXT,
    code TEXT,
    code_version TEXT,
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    performer_id VARCHAR(64) NOT NULL,
    performer_role VARCHAR(32) NOT NULL,
    performer_name TEXT NOT NULL,
    source VARCHAR(32) NOT NULL,
    source_detail TEXT NOT NULL,
    recorded_at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (id),
    CHECK (version = 1),
    UNIQUE (id, patient_id, facility_id),
    FOREIGN KEY(visit_id, patient_id, facility_id) REFERENCES fos_visit (id, patient_id, facility_id),
    FOREIGN KEY(performer_id, facility_id) REFERENCES fos_membership (id, facility_id),
    CHECK (performer_role IN ('nurse', 'clinician')),
    CHECK (source IN ('patient', 'caregiver', 'document', 'clinician')),
    UNIQUE (amends_id),
    UNIQUE (root_id, revision),
    FOREIGN KEY(amends_id, patient_id, facility_id) REFERENCES fos_history (id, patient_id, facility_id),
    FOREIGN KEY(root_id, patient_id, facility_id) REFERENCES fos_history (id, patient_id, facility_id),
    CHECK ((revision = 1 AND root_id = id AND amends_id IS NULL AND correction_reason = '') OR (revision > 1 AND amends_id IS NOT NULL AND length(correction_reason) > 0)),
    CHECK (certainty IN ('unconfirmed', 'confirmed', 'refuted')),
    CHECK (status != 'entered_in_error' OR amends_id IS NOT NULL),
    CHECK ((code_system IS NULL AND code IS NULL AND code_version IS NULL) OR (code_system IS NOT NULL AND code IS NOT NULL AND code_version IS NOT NULL)),
    CHECK (status IN ('active', 'resolved', 'entered_in_error'))
);

CREATE INDEX ix_fos_history_heads ON fos_history (facility_id, patient_id, id);

CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_history FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_history FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation();

CREATE TABLE fos_medication (
    dose TEXT NOT NULL,
    route TEXT NOT NULL,
    frequency TEXT NOT NULL,
    root_id VARCHAR(64) NOT NULL,
    revision INTEGER NOT NULL,
    label TEXT NOT NULL,
    status VARCHAR(32) NOT NULL,
    certainty VARCHAR(32) NOT NULL,
    effective_at TIMESTAMP WITH TIME ZONE NOT NULL,
    amends_id VARCHAR(64),
    correction_reason TEXT NOT NULL,
    code_system TEXT,
    code TEXT,
    code_version TEXT,
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    performer_id VARCHAR(64) NOT NULL,
    performer_role VARCHAR(32) NOT NULL,
    performer_name TEXT NOT NULL,
    source VARCHAR(32) NOT NULL,
    source_detail TEXT NOT NULL,
    recorded_at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (id),
    CHECK (version = 1),
    UNIQUE (id, patient_id, facility_id),
    FOREIGN KEY(visit_id, patient_id, facility_id) REFERENCES fos_visit (id, patient_id, facility_id),
    FOREIGN KEY(performer_id, facility_id) REFERENCES fos_membership (id, facility_id),
    CHECK (performer_role IN ('nurse', 'clinician')),
    CHECK (source IN ('patient', 'caregiver', 'document', 'clinician')),
    UNIQUE (amends_id),
    UNIQUE (root_id, revision),
    FOREIGN KEY(amends_id, patient_id, facility_id) REFERENCES fos_medication (id, patient_id, facility_id),
    FOREIGN KEY(root_id, patient_id, facility_id) REFERENCES fos_medication (id, patient_id, facility_id),
    CHECK ((revision = 1 AND root_id = id AND amends_id IS NULL AND correction_reason = '') OR (revision > 1 AND amends_id IS NOT NULL AND length(correction_reason) > 0)),
    CHECK (certainty IN ('unconfirmed', 'confirmed', 'refuted')),
    CHECK (status != 'entered_in_error' OR amends_id IS NOT NULL),
    CHECK ((code_system IS NULL AND code IS NULL AND code_version IS NULL) OR (code_system IS NOT NULL AND code IS NOT NULL AND code_version IS NOT NULL)),
    CHECK (status IN ('taking', 'not_taking', 'stopped', 'unknown', 'entered_in_error'))
);

CREATE INDEX ix_fos_medication_heads ON fos_medication (facility_id, patient_id, id);

CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_medication FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_medication FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation();
