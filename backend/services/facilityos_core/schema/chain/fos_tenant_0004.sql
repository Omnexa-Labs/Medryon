-- fos_tenant_0004: statements emitted by the frozen Alembic revision of the same name
-- (captured from alembic upgrade on PostgreSQL 16). Frozen: never edit; add a new revision.

ALTER TABLE fos_patient ADD COLUMN sex VARCHAR(16) DEFAULT 'unknown' NOT NULL;

ALTER TABLE fos_patient ADD COLUMN name_key TEXT DEFAULT '' NOT NULL;

ALTER TABLE fos_patient ADD COLUMN record_status VARCHAR(16) DEFAULT 'active' NOT NULL;

ALTER TABLE fos_patient ADD COLUMN duplicate_of VARCHAR(64);

ALTER TABLE fos_visit ADD COLUMN arrival_mode VARCHAR(16) DEFAULT 'walk_in' NOT NULL;

ALTER TABLE fos_visit ADD COLUMN acuity VARCHAR(16);

ALTER TABLE fos_visit ADD COLUMN queue_priority INTEGER DEFAULT '2' NOT NULL;

ALTER TABLE fos_visit ADD COLUMN triaged_at TIMESTAMP WITH TIME ZONE;

CREATE INDEX ix_fos_patient_name_key ON fos_patient (facility_id, name_key);

ALTER TABLE fos_patient ADD CONSTRAINT fk_fos_patient_duplicate_of FOREIGN KEY(duplicate_of, facility_id) REFERENCES fos_patient (id, facility_id);

ALTER TABLE fos_patient ADD CONSTRAINT ck_fos_patient_record_status CHECK ((record_status = 'active' AND duplicate_of IS NULL) OR (record_status = 'duplicate' AND duplicate_of IS NOT NULL AND duplicate_of != id));

CREATE INDEX ix_fos_visit_queue ON fos_visit (facility_id, status, queue_priority, registered_at, id);

CREATE TABLE fos_identity_review (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    candidate_id VARCHAR(64) NOT NULL,
    reasons JSON NOT NULL,
    opened_by VARCHAR(64) NOT NULL,
    opened_reason TEXT NOT NULL,
    opened_at TIMESTAMP WITH TIME ZONE NOT NULL,
    status VARCHAR(16) NOT NULL,
    surviving_id VARCHAR(64),
    history JSON NOT NULL,
    PRIMARY KEY (id),
    CHECK (version > 0),
    FOREIGN KEY(patient_id, facility_id) REFERENCES fos_patient (id, facility_id),
    FOREIGN KEY(candidate_id, facility_id) REFERENCES fos_patient (id, facility_id),
    FOREIGN KEY(opened_by, facility_id) REFERENCES fos_membership (id, facility_id),
    CHECK (patient_id != candidate_id),
    CHECK (status IN ('open', 'distinct', 'duplicate')),
    CHECK ((status = 'duplicate') = (surviving_id IS NOT NULL) AND (surviving_id IS NULL OR surviving_id IN (patient_id, candidate_id))),
    UNIQUE (patient_id, candidate_id)
);

CREATE INDEX ix_fos_identity_review_candidate ON fos_identity_review (facility_id, candidate_id);

CREATE INDEX ix_fos_identity_review_queue ON fos_identity_review (facility_id, status, id);

CREATE TABLE fos_patient_identifier (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    system VARCHAR(32) NOT NULL,
    value TEXT NOT NULL,
    normalized VARCHAR(128) NOT NULL,
    recorded_by VARCHAR(64) NOT NULL,
    recorded_at TIMESTAMP WITH TIME ZONE NOT NULL,
    status VARCHAR(16) NOT NULL,
    retired_by VARCHAR(64),
    retired_at TIMESTAMP WITH TIME ZONE,
    retired_reason TEXT NOT NULL,
    PRIMARY KEY (id),
    CHECK (version > 0),
    FOREIGN KEY(patient_id, facility_id) REFERENCES fos_patient (id, facility_id),
    FOREIGN KEY(recorded_by, facility_id) REFERENCES fos_membership (id, facility_id),
    FOREIGN KEY(retired_by, facility_id) REFERENCES fos_membership (id, facility_id),
    CHECK (system IN ('national_id', 'health_insurance', 'external_mrn', 'phone')),
    CHECK ((status = 'active' AND retired_by IS NULL AND retired_at IS NULL AND retired_reason = '') OR (status = 'retired' AND retired_by IS NOT NULL AND retired_at IS NOT NULL AND length(retired_reason) > 0))
);

CREATE UNIQUE INDEX uq_fos_identifier_active ON fos_patient_identifier (patient_id, system, normalized) WHERE status = 'active';

CREATE INDEX ix_fos_identifier_match ON fos_patient_identifier (facility_id, system, normalized);

CREATE INDEX ix_fos_identifier_patient ON fos_patient_identifier (facility_id, patient_id, id);

CREATE TABLE fos_triage (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    revision INTEGER NOT NULL,
    chief_complaint TEXT NOT NULL,
    duration TEXT NOT NULL,
    acuity VARCHAR(16) NOT NULL,
    acuity_reason TEXT NOT NULL,
    consciousness VARCHAR(16) NOT NULL,
    pain_score INTEGER,
    red_flags TEXT NOT NULL,
    population_note TEXT NOT NULL,
    performer_id VARCHAR(64) NOT NULL,
    performer_role VARCHAR(32) NOT NULL,
    performer_name TEXT NOT NULL,
    recorded_at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (id),
    CHECK (version = 1),
    FOREIGN KEY(visit_id, patient_id, facility_id) REFERENCES fos_visit (id, patient_id, facility_id),
    FOREIGN KEY(performer_id, facility_id) REFERENCES fos_membership (id, facility_id),
    UNIQUE (visit_id, revision),
    CHECK (revision > 0 AND (revision = 1 OR length(acuity_reason) > 0)),
    CHECK (performer_role IN ('nurse', 'clinician')),
    CHECK (acuity IN ('emergency', 'very_urgent', 'urgent', 'routine')),
    CHECK (consciousness IN ('alert', 'voice', 'pain', 'unresponsive')),
    CHECK (pain_score IS NULL OR pain_score BETWEEN 0 AND 10)
);

CREATE INDEX ix_fos_triage_visit ON fos_triage (facility_id, visit_id, revision);

CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_triage FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_triage FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation();
