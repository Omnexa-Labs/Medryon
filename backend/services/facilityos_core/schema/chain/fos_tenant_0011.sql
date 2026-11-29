-- fos_tenant_0011: statements emitted by the frozen Alembic revision of the same name
-- (captured from alembic upgrade on PostgreSQL 16). Frozen: never edit; add a new revision.

CREATE TABLE fos_demographic_change (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    before JSON NOT NULL,
    after JSON NOT NULL,
    reason TEXT NOT NULL,
    changed_by VARCHAR(64) NOT NULL,
    changed_at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (id),
    CHECK (version = 1),
    FOREIGN KEY(patient_id, facility_id) REFERENCES fos_patient (id, facility_id),
    FOREIGN KEY(changed_by, facility_id) REFERENCES fos_membership (id, facility_id),
    CHECK (length(reason) > 0)
);

CREATE INDEX ix_fos_demographic_change_patient ON fos_demographic_change (facility_id, patient_id, changed_at);

CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_demographic_change FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_demographic_change FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation();
