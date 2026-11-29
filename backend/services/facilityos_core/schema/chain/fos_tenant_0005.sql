-- fos_tenant_0005: statements emitted by the frozen Alembic revision of the same name
-- (captured from alembic upgrade on PostgreSQL 16). Frozen: never edit; add a new revision.

ALTER TABLE fos_service ADD COLUMN waiting_limits JSON DEFAULT '{}' NOT NULL;

CREATE INDEX ix_fos_visit_recent ON fos_visit (facility_id, patient_id, registered_at, id);

CREATE INDEX ix_fos_task_due ON fos_task (due_at, id) WHERE status != 'completed' AND required;

CREATE TABLE fos_escalation (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    service VARCHAR(64) NOT NULL,
    subject_kind VARCHAR(32) NOT NULL,
    subject_id VARCHAR(64) NOT NULL,
    due_at TIMESTAMP WITH TIME ZONE NOT NULL,
    limit_minutes INTEGER,
    opened_at TIMESTAMP WITH TIME ZONE NOT NULL,
    status VARCHAR(16) NOT NULL,
    acknowledged_by VARCHAR(64),
    acknowledged_at TIMESTAMP WITH TIME ZONE,
    acknowledgement_note TEXT NOT NULL,
    resolved_at TIMESTAMP WITH TIME ZONE,
    resolution VARCHAR(64) NOT NULL,
    PRIMARY KEY (id),
    CHECK (version > 0),
    FOREIGN KEY(visit_id, patient_id, facility_id) REFERENCES fos_visit (id, patient_id, facility_id),
    FOREIGN KEY(acknowledged_by, facility_id) REFERENCES fos_membership (id, facility_id),
    UNIQUE (subject_kind, subject_id),
    CHECK (subject_kind IN ('visit_waiting', 'task_overdue', 'result_unacknowledged')),
    CHECK (status IN ('open', 'resolved')),
    CHECK ((acknowledged_by IS NULL) = (acknowledged_at IS NULL)),
    CHECK ((status = 'open' AND resolved_at IS NULL AND resolution = '') OR (status = 'resolved' AND resolved_at IS NOT NULL AND length(resolution) > 0))
);

CREATE INDEX ix_fos_escalation_inbox ON fos_escalation (facility_id, service, status, due_at, id);
