-- fos_tenant_0008: statements emitted by the frozen Alembic revision of the same name
-- (captured from alembic upgrade on PostgreSQL 16). Frozen: never edit; add a new revision.

ALTER TABLE fos_service ADD COLUMN escalation_lead_id VARCHAR(64);

ALTER TABLE fos_service ADD COLUMN escalation_after_minutes INTEGER;

ALTER TABLE fos_escalation ADD COLUMN level INTEGER DEFAULT '1' NOT NULL;

ALTER TABLE fos_escalation ADD COLUMN escalated_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE fos_escalation ADD COLUMN escalated_to VARCHAR(64);

ALTER TABLE fos_escalation ADD CONSTRAINT ck_fos_escalation_level CHECK (level IN (1, 2) AND (level = 2) = (escalated_at IS NOT NULL));

CREATE TABLE fos_notification (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    recipient_id VARCHAR(64) NOT NULL,
    category VARCHAR(32) NOT NULL,
    service VARCHAR(64) NOT NULL,
    reference_kind VARCHAR(32) NOT NULL,
    reference_id VARCHAR(64) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    read_at TIMESTAMP WITH TIME ZONE,
    PRIMARY KEY (id),
    CHECK (version > 0),
    FOREIGN KEY(recipient_id, facility_id) REFERENCES fos_membership (id, facility_id),
    UNIQUE (recipient_id, category, reference_id)
);

CREATE INDEX ix_fos_notification_inbox ON fos_notification (facility_id, recipient_id, created_at, id);
