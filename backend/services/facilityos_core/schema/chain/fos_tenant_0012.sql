-- fos_tenant_0012: statements emitted by the frozen Alembic revision of the same name
-- (captured from alembic upgrade on PostgreSQL 16). Frozen: never edit; add a new revision.

CREATE TABLE fos_prescription (
    prescriber_id VARCHAR(64) NOT NULL,
    items JSON NOT NULL,
    valid_until VARCHAR(10) NOT NULL,
    repeats_allowed INTEGER NOT NULL,
    note TEXT NOT NULL,
    encounter_id VARCHAR(64),
    replaces_id VARCHAR(64),
    status VARCHAR(16) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    ended_at TIMESTAMP WITH TIME ZONE,
    ended_by VARCHAR(64),
    ended_reason TEXT NOT NULL,
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    PRIMARY KEY (id),
    CHECK (version > 0),
    UNIQUE (id, patient_id, facility_id),
    FOREIGN KEY(visit_id, patient_id, facility_id) REFERENCES fos_visit (id, patient_id, facility_id),
    FOREIGN KEY(prescriber_id, facility_id) REFERENCES fos_membership (id, facility_id),
    FOREIGN KEY(encounter_id, patient_id, facility_id) REFERENCES fos_encounter (id, patient_id, facility_id),
    FOREIGN KEY(replaces_id, patient_id, facility_id) REFERENCES fos_prescription (id, patient_id, facility_id),
    CHECK (status IN ('draft', 'issued', 'cancelled', 'replaced')),
    CHECK (repeats_allowed BETWEEN 0 AND 11),
    CHECK ((status IN ('cancelled', 'replaced')) = (ended_at IS NOT NULL))
);

CREATE INDEX ix_fos_prescription_visit ON fos_prescription (facility_id, visit_id, id);

CREATE TABLE fos_prescription_intent (
    prescription_id VARCHAR(64) NOT NULL,
    author_id VARCHAR(64) NOT NULL,
    challenge TEXT NOT NULL,
    payload_hash VARCHAR(64) NOT NULL,
    prescription_version INTEGER NOT NULL,
    chart_revision INTEGER NOT NULL,
    scope_id VARCHAR(64) NOT NULL,
    scope_version INTEGER NOT NULL,
    membership_version INTEGER NOT NULL,
    signing_key_id VARCHAR(64) NOT NULL,
    signing_scheme TEXT NOT NULL,
    signing_approval_reference TEXT NOT NULL,
    safety JSON NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    status VARCHAR(16) NOT NULL,
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    PRIMARY KEY (id),
    CHECK (version > 0),
    UNIQUE (id, patient_id, facility_id),
    FOREIGN KEY(prescription_id, patient_id, facility_id) REFERENCES fos_prescription (id, patient_id, facility_id),
    FOREIGN KEY(author_id, facility_id) REFERENCES fos_membership (id, facility_id),
    CHECK (status IN ('frozen', 'consumed'))
);

CREATE INDEX ix_fos_prescription_intent ON fos_prescription_intent (facility_id, prescription_id, id);

CREATE TABLE fos_issued_prescription (
    prescription_id VARCHAR(64) NOT NULL,
    intent_id VARCHAR(64) NOT NULL,
    prescriber_id VARCHAR(64) NOT NULL,
    prescriber_name TEXT NOT NULL,
    items JSON NOT NULL,
    valid_until VARCHAR(10) NOT NULL,
    repeats_allowed INTEGER NOT NULL,
    note TEXT NOT NULL,
    safety JSON NOT NULL,
    safety_override_reason TEXT NOT NULL,
    payload_hash VARCHAR(64) NOT NULL,
    signature TEXT NOT NULL,
    signing_key_id VARCHAR(64) NOT NULL,
    signing_scheme TEXT NOT NULL,
    signing_approval_reference TEXT NOT NULL,
    replaces_id VARCHAR(64),
    issued_at TIMESTAMP WITH TIME ZONE NOT NULL,
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    PRIMARY KEY (id),
    CHECK (version = 1),
    FOREIGN KEY(prescription_id, patient_id, facility_id) REFERENCES fos_prescription (id, patient_id, facility_id),
    FOREIGN KEY(intent_id, patient_id, facility_id) REFERENCES fos_prescription_intent (id, patient_id, facility_id),
    FOREIGN KEY(prescriber_id, facility_id) REFERENCES fos_membership (id, facility_id),
    UNIQUE (prescription_id),
    UNIQUE (intent_id)
);

CREATE INDEX ix_fos_issued_prescription_visit ON fos_issued_prescription (facility_id, visit_id, id);

CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_issued_prescription FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_issued_prescription FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation();
