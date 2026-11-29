-- fos_tenant_0009: statements emitted by the frozen Alembic revision of the same name
-- (captured from alembic upgrade on PostgreSQL 16). Frozen: never edit; add a new revision.

ALTER TABLE fos_service ADD COLUMN result_limit_minutes INTEGER;

CREATE TABLE fos_order (
    category VARCHAR(32) NOT NULL,
    test_name TEXT NOT NULL,
    priority VARCHAR(16) NOT NULL,
    clinical_note TEXT NOT NULL,
    specimen_type TEXT NOT NULL,
    performing_service VARCHAR(64) NOT NULL,
    requester_id VARCHAR(64) NOT NULL,
    requester_service VARCHAR(64) NOT NULL,
    owner_id VARCHAR(64) NOT NULL,
    encounter_id VARCHAR(64),
    code_system TEXT,
    code TEXT,
    code_version TEXT,
    status VARCHAR(16) NOT NULL,
    requested_at TIMESTAMP WITH TIME ZONE NOT NULL,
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
    FOREIGN KEY(requester_id, facility_id) REFERENCES fos_membership (id, facility_id),
    FOREIGN KEY(owner_id, facility_id) REFERENCES fos_membership (id, facility_id),
    FOREIGN KEY(encounter_id, patient_id, facility_id) REFERENCES fos_encounter (id, patient_id, facility_id),
    CHECK (category IN ('laboratory')),
    CHECK (priority IN ('routine', 'urgent', 'stat')),
    CHECK (status IN ('requested', 'collected', 'in_progress', 'reported', 'cancelled')),
    CHECK ((status = 'cancelled') = (ended_at IS NOT NULL)),
    CHECK ((code_system IS NULL AND code IS NULL AND code_version IS NULL) OR (code_system IS NOT NULL AND code IS NOT NULL AND code_version IS NOT NULL))
);

CREATE INDEX ix_fos_order_visit ON fos_order (facility_id, visit_id, id);

CREATE INDEX ix_fos_order_worklist ON fos_order (facility_id, performing_service, status, requested_at, id);

CREATE INDEX ix_fos_order_owner ON fos_order (facility_id, owner_id, status);

CREATE TABLE fos_specimen (
    order_id VARCHAR(64) NOT NULL,
    specimen_type TEXT NOT NULL,
    accession VARCHAR(32) NOT NULL,
    collected_by VARCHAR(64) NOT NULL,
    collected_at TIMESTAMP WITH TIME ZONE NOT NULL,
    status VARCHAR(16) NOT NULL,
    received_by VARCHAR(64),
    received_at TIMESTAMP WITH TIME ZONE,
    rejected_by VARCHAR(64),
    rejected_at TIMESTAMP WITH TIME ZONE,
    rejected_reason TEXT NOT NULL,
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    PRIMARY KEY (id),
    CHECK (version > 0),
    UNIQUE (id, order_id, facility_id),
    FOREIGN KEY(order_id, patient_id, facility_id) REFERENCES fos_order (id, patient_id, facility_id),
    FOREIGN KEY(collected_by, facility_id) REFERENCES fos_membership (id, facility_id),
    UNIQUE (facility_id, accession),
    CHECK (status IN ('collected', 'received', 'rejected')),
    CHECK ((status = 'rejected') = (rejected_at IS NOT NULL))
);

CREATE INDEX ix_fos_specimen_order ON fos_specimen (facility_id, order_id, id);

CREATE UNIQUE INDEX uq_fos_specimen_usable ON fos_specimen (order_id) WHERE status != 'rejected';

CREATE TABLE fos_lab_report (
    order_id VARCHAR(64) NOT NULL,
    specimen_id VARCHAR(64) NOT NULL,
    values JSON NOT NULL,
    comment TEXT NOT NULL,
    entered_by VARCHAR(64) NOT NULL,
    entered_at TIMESTAMP WITH TIME ZONE NOT NULL,
    status VARCHAR(16) NOT NULL,
    amendment_reason TEXT NOT NULL,
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    PRIMARY KEY (id),
    CHECK (version > 0),
    FOREIGN KEY(order_id, patient_id, facility_id) REFERENCES fos_order (id, patient_id, facility_id),
    FOREIGN KEY(specimen_id, order_id, facility_id) REFERENCES fos_specimen (id, order_id, facility_id),
    FOREIGN KEY(entered_by, facility_id) REFERENCES fos_membership (id, facility_id),
    CHECK (status IN ('preliminary', 'verified'))
);

CREATE UNIQUE INDEX uq_fos_lab_report_open ON fos_lab_report (order_id) WHERE status = 'preliminary';

CREATE INDEX ix_fos_lab_report_order ON fos_lab_report (facility_id, order_id, id);

CREATE TABLE fos_lab_result (
    order_id VARCHAR(64) NOT NULL,
    specimen_id VARCHAR(64) NOT NULL,
    report_id VARCHAR(64) NOT NULL,
    revision INTEGER NOT NULL,
    status VARCHAR(16) NOT NULL,
    values JSON NOT NULL,
    comment TEXT NOT NULL,
    critical BOOLEAN NOT NULL,
    entered_by VARCHAR(64) NOT NULL,
    verified_by VARCHAR(64) NOT NULL,
    verifier_name TEXT NOT NULL,
    self_verified BOOLEAN NOT NULL,
    amendment_reason TEXT NOT NULL,
    verified_at TIMESTAMP WITH TIME ZONE NOT NULL,
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    PRIMARY KEY (id),
    CHECK (version = 1),
    UNIQUE (id, patient_id, facility_id),
    FOREIGN KEY(order_id, patient_id, facility_id) REFERENCES fos_order (id, patient_id, facility_id),
    FOREIGN KEY(specimen_id, order_id, facility_id) REFERENCES fos_specimen (id, order_id, facility_id),
    FOREIGN KEY(verified_by, facility_id) REFERENCES fos_membership (id, facility_id),
    UNIQUE (order_id, revision),
    UNIQUE (report_id),
    CHECK ((revision = 1 AND status = 'final' AND amendment_reason = '') OR (revision > 1 AND status = 'amended' AND length(amendment_reason) > 0))
);

CREATE INDEX ix_fos_lab_result_visit ON fos_lab_result (facility_id, visit_id, id);

CREATE TABLE fos_result_review (
    order_id VARCHAR(64) NOT NULL,
    result_id VARCHAR(64) NOT NULL,
    result_revision INTEGER NOT NULL,
    critical BOOLEAN NOT NULL,
    owner_id VARCHAR(64) NOT NULL,
    service VARCHAR(64) NOT NULL,
    status VARCHAR(16) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    acknowledged_by VARCHAR(64),
    acknowledged_at TIMESTAMP WITH TIME ZONE,
    resolved_by VARCHAR(64),
    resolved_at TIMESTAMP WITH TIME ZONE,
    outcome VARCHAR(16) NOT NULL,
    resolution TEXT NOT NULL,
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    PRIMARY KEY (id),
    CHECK (version > 0),
    FOREIGN KEY(result_id, patient_id, facility_id) REFERENCES fos_lab_result (id, patient_id, facility_id),
    FOREIGN KEY(owner_id, facility_id) REFERENCES fos_membership (id, facility_id),
    UNIQUE (result_id),
    CHECK (status IN ('open', 'acknowledged', 'resolved', 'superseded')),
    CHECK (outcome IN ('', 'action_taken', 'no_action')),
    CHECK (status != 'resolved' OR (resolved_at IS NOT NULL AND outcome != '' AND length(resolution) > 0))
);

CREATE INDEX ix_fos_result_review_due ON fos_result_review (facility_id, service, status, created_at);

CREATE INDEX ix_fos_result_review_owner ON fos_result_review (facility_id, owner_id, status, id);

CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_lab_result FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_lab_result FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation();
