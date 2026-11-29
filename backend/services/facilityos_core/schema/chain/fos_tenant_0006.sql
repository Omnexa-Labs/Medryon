-- fos_tenant_0006: statements emitted by the frozen Alembic revision of the same name
-- (captured from alembic upgrade on PostgreSQL 16). Frozen: never edit; add a new revision.

CREATE TABLE fos_patient_link (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    code_hash VARCHAR(64) NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    requested_by VARCHAR(64) NOT NULL,
    requested_at TIMESTAMP WITH TIME ZONE NOT NULL,
    status VARCHAR(16) NOT NULL,
    medapp_subject VARCHAR(64),
    confirmed_at TIMESTAMP WITH TIME ZONE,
    ended_at TIMESTAMP WITH TIME ZONE,
    ended_by VARCHAR(64),
    ended_reason TEXT NOT NULL,
    PRIMARY KEY (id),
    CHECK (version > 0),
    FOREIGN KEY(patient_id, facility_id) REFERENCES fos_patient (id, facility_id),
    FOREIGN KEY(requested_by, facility_id) REFERENCES fos_membership (id, facility_id),
    CHECK (status IN ('pending', 'active', 'ended')),
    CHECK ((status = 'pending') = (confirmed_at IS NULL AND ended_at IS NULL) OR status = 'ended'),
    CHECK (status != 'active' OR medapp_subject IS NOT NULL),
    CHECK ((status = 'ended') = (ended_at IS NOT NULL)),
    UNIQUE (code_hash)
);

CREATE UNIQUE INDEX uq_fos_patient_link_account ON fos_patient_link (facility_id, medapp_subject) WHERE status = 'active';

CREATE INDEX ix_fos_patient_link_patient ON fos_patient_link (facility_id, patient_id, id);

CREATE UNIQUE INDEX uq_fos_patient_link_current ON fos_patient_link (patient_id) WHERE status != 'ended';
