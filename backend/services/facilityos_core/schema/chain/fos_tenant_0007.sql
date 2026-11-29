-- fos_tenant_0007: statements emitted by the frozen Alembic revision of the same name
-- (captured from alembic upgrade on PostgreSQL 16). Frozen: never edit; add a new revision.

ALTER TABLE fos_service ADD COLUMN queue_capacity INTEGER;

ALTER TABLE fos_service ADD COLUMN clinician_capacity INTEGER;

ALTER TABLE fos_visit ADD COLUMN capacity_override TEXT DEFAULT '' NOT NULL;

CREATE TABLE fos_clinic_session (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    service VARCHAR(64) NOT NULL,
    starts_at TIMESTAMP WITH TIME ZONE NOT NULL,
    ends_at TIMESTAMP WITH TIME ZONE NOT NULL,
    capacity INTEGER NOT NULL,
    booked INTEGER NOT NULL,
    clinician_id VARCHAR(64),
    status VARCHAR(16) NOT NULL,
    note TEXT NOT NULL,
    PRIMARY KEY (id),
    CHECK (version > 0),
    UNIQUE (id, facility_id),
    FOREIGN KEY(clinician_id, facility_id) REFERENCES fos_membership (id, facility_id),
    CHECK (ends_at > starts_at),
    CHECK (capacity > 0 AND booked >= 0 AND booked <= capacity),
    CHECK (status IN ('open', 'closed'))
);

CREATE INDEX ix_fos_session_schedule ON fos_clinic_session (facility_id, service, starts_at, id);

CREATE TABLE fos_visit_route (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    from_service VARCHAR(64) NOT NULL,
    to_service VARCHAR(64) NOT NULL,
    reason TEXT NOT NULL,
    capacity_override TEXT NOT NULL,
    routed_by VARCHAR(64) NOT NULL,
    routed_at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (id),
    CHECK (version = 1),
    FOREIGN KEY(visit_id, patient_id, facility_id) REFERENCES fos_visit (id, patient_id, facility_id),
    FOREIGN KEY(routed_by, facility_id) REFERENCES fos_membership (id, facility_id),
    CHECK (from_service != to_service)
);

CREATE INDEX ix_fos_visit_route_visit ON fos_visit_route (facility_id, visit_id, routed_at);

CREATE TABLE fos_appointment (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    session_id VARCHAR(64) NOT NULL,
    service VARCHAR(64) NOT NULL,
    reason TEXT NOT NULL,
    booked_by VARCHAR(64) NOT NULL,
    booked_at TIMESTAMP WITH TIME ZONE NOT NULL,
    status VARCHAR(16) NOT NULL,
    visit_id VARCHAR(64),
    reschedule_of VARCHAR(64),
    ended_at TIMESTAMP WITH TIME ZONE,
    ended_by VARCHAR(64),
    ended_reason TEXT NOT NULL,
    PRIMARY KEY (id),
    CHECK (version > 0),
    UNIQUE (id, patient_id, facility_id),
    FOREIGN KEY(patient_id, facility_id) REFERENCES fos_patient (id, facility_id),
    FOREIGN KEY(session_id, facility_id) REFERENCES fos_clinic_session (id, facility_id),
    FOREIGN KEY(booked_by, facility_id) REFERENCES fos_membership (id, facility_id),
    FOREIGN KEY(visit_id, patient_id, facility_id) REFERENCES fos_visit (id, patient_id, facility_id),
    FOREIGN KEY(reschedule_of, patient_id, facility_id) REFERENCES fos_appointment (id, patient_id, facility_id),
    CHECK (status IN ('booked', 'arrived', 'cancelled', 'rescheduled', 'no_show')),
    CHECK ((status = 'arrived') = (visit_id IS NOT NULL)),
    CHECK ((status IN ('booked', 'arrived')) = (ended_at IS NULL))
);

CREATE INDEX ix_fos_appointment_patient ON fos_appointment (facility_id, patient_id, id);

CREATE UNIQUE INDEX uq_fos_appointment_open ON fos_appointment (session_id, patient_id) WHERE status = 'booked';

CREATE INDEX ix_fos_appointment_session ON fos_appointment (facility_id, session_id, id);

CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_visit_route FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_visit_route FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation();
