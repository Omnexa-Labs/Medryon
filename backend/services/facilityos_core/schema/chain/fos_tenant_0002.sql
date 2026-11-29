-- fos_tenant_0002: statements emitted by the frozen Alembic revision of the same name
-- (captured from alembic upgrade on PostgreSQL 16). Frozen: never edit; add a new revision.

ALTER TABLE fos_membership ADD COLUMN display_name TEXT DEFAULT '' NOT NULL;

ALTER TABLE fos_membership ADD COLUMN status VARCHAR(32) DEFAULT 'active' NOT NULL;

ALTER TABLE fos_membership ADD COLUMN invitation_expires_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE fos_membership ADD COLUMN invited_by VARCHAR(64);

ALTER TABLE fos_membership ADD COLUMN accepted_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE fos_membership ADD COLUMN duty_until TIMESTAMP WITH TIME ZONE;

ALTER TABLE fos_membership ADD COLUMN credential_status VARCHAR(32) DEFAULT 'legacy' NOT NULL;

ALTER TABLE fos_membership ADD COLUMN credential_sequence INTEGER DEFAULT '0' NOT NULL;

ALTER TABLE fos_membership ADD COLUMN credential_actions JSON DEFAULT '[]' NOT NULL;

ALTER TABLE fos_membership ADD COLUMN status_reason TEXT DEFAULT '' NOT NULL;

UPDATE fos_membership SET status='suspended', on_duty=false WHERE active=false;

CREATE INDEX ix_fos_membership_subject ON fos_membership (subject, facility_id);

CREATE INDEX ix_fos_membership_facility ON fos_membership (facility_id, id);

CREATE INDEX ix_fos_duty_expiry ON fos_membership (duty_until, id) WHERE active AND on_duty AND duty_until IS NOT NULL;

CREATE INDEX ix_fos_credential_expiry ON fos_membership (eligible_until, id) WHERE active AND on_duty AND role IN ('clinician', 'nurse');

CREATE TABLE fos_facility (
    display_name TEXT NOT NULL,
    organization_name TEXT NOT NULL,
    country VARCHAR(2) NOT NULL,
    timezone VARCHAR(64) NOT NULL,
    registration_reference TEXT NOT NULL,
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (facility_id)
);

CREATE TABLE fos_unit (
    code VARCHAR(64) NOT NULL,
    display_name TEXT NOT NULL,
    active BOOLEAN NOT NULL,
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (facility_id, code),
    UNIQUE (id, facility_id)
);

CREATE TABLE fos_coverage_case (
    membership_id VARCHAR(64) NOT NULL,
    service VARCHAR(64) NOT NULL,
    reason TEXT NOT NULL,
    status VARCHAR(32) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    accepted_by VARCHAR(64),
    accepted_at TIMESTAMP WITH TIME ZONE,
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(membership_id, facility_id) REFERENCES fos_membership (id, facility_id)
);

CREATE INDEX ix_fos_coverage_queue ON fos_coverage_case (facility_id, service, status, id);

CREATE TABLE fos_credential_review (
    membership_id VARCHAR(64) NOT NULL,
    reviewer_id VARCHAR(64) NOT NULL,
    evidence_reference TEXT NOT NULL,
    decision VARCHAR(32) NOT NULL,
    reason TEXT NOT NULL,
    assertion_hash VARCHAR(64) NOT NULL,
    issuer TEXT NOT NULL,
    sequence INTEGER NOT NULL,
    eligibility_snapshot JSON NOT NULL,
    reviewed_at TIMESTAMP WITH TIME ZONE NOT NULL,
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(membership_id, facility_id) REFERENCES fos_membership (id, facility_id),
    FOREIGN KEY(reviewer_id, facility_id) REFERENCES fos_membership (id, facility_id)
);

CREATE INDEX ix_fos_review_member ON fos_credential_review (facility_id, membership_id, id);

CREATE TABLE fos_service (
    code VARCHAR(64) NOT NULL,
    display_name TEXT NOT NULL,
    unit_id VARCHAR(64) NOT NULL,
    active BOOLEAN NOT NULL,
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (facility_id, code),
    FOREIGN KEY(unit_id, facility_id) REFERENCES fos_unit (id, facility_id)
);

CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_credential_review FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_credential_review FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation();
