-- fos_control_0001: statements emitted by the frozen Alembic revision of the same name
-- (captured from alembic upgrade on PostgreSQL 16). Frozen: never edit; add a new revision.

CREATE TABLE fos_context_grant (
    id VARCHAR(64) NOT NULL,
    subject VARCHAR(64) NOT NULL,
    authority_id VARCHAR(64) NOT NULL,
    epoch INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    membership_id VARCHAR(64) NOT NULL,
    label VARCHAR(160) NOT NULL,
    active BOOLEAN NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (subject, authority_id, membership_id)
);

CREATE INDEX ix_fos_context_grant_subject ON fos_context_grant (subject);

CREATE TABLE fos_facility_context (
    handle_hash VARCHAR(64) NOT NULL,
    grant_id VARCHAR(64) NOT NULL,
    subject VARCHAR(64) NOT NULL,
    session_id VARCHAR(64),
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    revoked BOOLEAN NOT NULL,
    PRIMARY KEY (handle_hash)
);
