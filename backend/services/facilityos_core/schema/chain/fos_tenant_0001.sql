-- fos_tenant_0001: statements emitted by the frozen Alembic revision of the same name
-- (captured from alembic upgrade on PostgreSQL 16). Frozen: never edit; add a new revision.

CREATE TABLE fos_authority (
    id VARCHAR(64) NOT NULL,
    epoch INTEGER NOT NULL,
    active BOOLEAN NOT NULL,
    PRIMARY KEY (id)
);

CREATE TABLE fos_membership (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    subject VARCHAR(64) NOT NULL,
    role TEXT NOT NULL,
    service TEXT NOT NULL,
    active BOOLEAN NOT NULL,
    on_duty BOOLEAN NOT NULL,
    practitioner_id VARCHAR(64),
    credential_reference TEXT,
    credential_version TEXT,
    eligible_until TIMESTAMP WITH TIME ZONE,
    privileges JSON NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (id, facility_id),
    CHECK (version > 0),
    UNIQUE (facility_id, subject, role, service)
);

CREATE TABLE fos_patient (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    mrn VARCHAR(64) NOT NULL,
    display_name TEXT NOT NULL,
    date_of_birth TEXT,
    identity_certainty TEXT NOT NULL,
    chart_revision INTEGER NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (id, facility_id),
    CHECK (version > 0),
    UNIQUE (facility_id, mrn)
);

CREATE INDEX ix_fos_patient_list ON fos_patient (facility_id, id);

CREATE TABLE fos_draft (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    encounter_id VARCHAR(64) NOT NULL,
    author_id VARCHAR(64) NOT NULL,
    content TEXT NOT NULL,
    status TEXT NOT NULL,
    amends_id VARCHAR(64),
    PRIMARY KEY (id),
    UNIQUE (id, facility_id),
    CHECK (version > 0),
    UNIQUE (id, visit_id, patient_id, facility_id)
);

CREATE INDEX ix_fos_draft_patient ON fos_draft (facility_id, patient_id, id);

CREATE TABLE fos_sign_intent (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    draft_id VARCHAR(64) NOT NULL,
    author_id VARCHAR(64) NOT NULL,
    challenge TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    draft_version INTEGER NOT NULL,
    chart_revision INTEGER NOT NULL,
    scope_id VARCHAR(64) NOT NULL,
    scope_version INTEGER NOT NULL,
    membership_version INTEGER NOT NULL,
    signing_key_id VARCHAR(64) NOT NULL,
    signing_scheme TEXT NOT NULL,
    signing_approval_reference TEXT NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    status TEXT NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (id, facility_id),
    CHECK (version > 0),
    UNIQUE (id, visit_id, patient_id, facility_id)
);

CREATE INDEX ix_fos_sign_intent_patient ON fos_sign_intent (facility_id, patient_id, id);

CREATE TABLE fos_signed_note (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    encounter_id VARCHAR(64) NOT NULL,
    draft_id VARCHAR(64) NOT NULL,
    intent_id VARCHAR(64) NOT NULL,
    author_id VARCHAR(64) NOT NULL,
    content TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    signature TEXT NOT NULL,
    signing_key_id VARCHAR(64) NOT NULL,
    signing_scheme TEXT NOT NULL,
    signing_approval_reference TEXT NOT NULL,
    signed_at TIMESTAMP WITH TIME ZONE NOT NULL,
    amends_id VARCHAR(64),
    PRIMARY KEY (id),
    UNIQUE (id, facility_id),
    CHECK (version > 0),
    UNIQUE (id, visit_id, patient_id, facility_id),
    UNIQUE (intent_id),
    UNIQUE (draft_id)
);

CREATE INDEX ix_fos_signed_note_patient ON fos_signed_note (facility_id, patient_id, id);

CREATE TABLE fos_receipt (
    id VARCHAR(64) NOT NULL,
    authority_id VARCHAR(64) NOT NULL,
    actor VARCHAR(64) NOT NULL,
    membership_id VARCHAR(64) NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    action VARCHAR(64) NOT NULL,
    key VARCHAR(128) NOT NULL,
    payload_hash VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64),
    response JSON NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (authority_id, actor, action, key)
);

CREATE TABLE fos_audit (
    id VARCHAR(64) NOT NULL,
    operation_id VARCHAR(64) NOT NULL,
    actor VARCHAR(64) NOT NULL,
    membership_id VARCHAR(64) NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64),
    action VARCHAR(64) NOT NULL,
    resource_id VARCHAR(64) NOT NULL,
    resource_version INTEGER NOT NULL,
    payload_hash VARCHAR(64) NOT NULL,
    at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (operation_id)
);

CREATE TABLE fos_outbox (
    id VARCHAR(64) NOT NULL,
    envelope JSON NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    next_attempt_at TIMESTAMP WITH TIME ZONE NOT NULL,
    lease_token VARCHAR(64),
    leased_until TIMESTAMP WITH TIME ZONE,
    published_at TIMESTAMP WITH TIME ZONE,
    attempts INTEGER NOT NULL,
    PRIMARY KEY (id)
);

CREATE INDEX ix_fos_outbox_pending ON fos_outbox (next_attempt_at, id) WHERE published_at IS NULL;

CREATE TABLE fos_visit (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    service TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL,
    registered_at TIMESTAMP WITH TIME ZONE NOT NULL,
    disposition TEXT,
    PRIMARY KEY (id),
    UNIQUE (id, facility_id),
    CHECK (version > 0),
    FOREIGN KEY(patient_id, facility_id) REFERENCES fos_patient (id, facility_id),
    UNIQUE (id, patient_id, facility_id)
);

CREATE INDEX ix_fos_visit_patient ON fos_visit (facility_id, patient_id, id);

CREATE TABLE fos_scope (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    service TEXT NOT NULL,
    holder_id VARCHAR(64) NOT NULL,
    started_at TIMESTAMP WITH TIME ZONE NOT NULL,
    ended_at TIMESTAMP WITH TIME ZONE,
    PRIMARY KEY (id),
    UNIQUE (id, facility_id),
    CHECK (version > 0),
    FOREIGN KEY(patient_id, facility_id) REFERENCES fos_patient (id, facility_id),
    UNIQUE (id, visit_id, patient_id, facility_id),
    FOREIGN KEY(visit_id, patient_id, facility_id) REFERENCES fos_visit (id, patient_id, facility_id),
    FOREIGN KEY(holder_id, facility_id) REFERENCES fos_membership (id, facility_id)
);

CREATE UNIQUE INDEX uq_fos_active_scope ON fos_scope (visit_id, service) WHERE ended_at IS NULL;

CREATE INDEX ix_fos_scope_patient ON fos_scope (facility_id, patient_id, id);

CREATE TABLE fos_observation (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    concept TEXT NOT NULL,
    value TEXT NOT NULL,
    unit TEXT NOT NULL,
    effective_at TIMESTAMP WITH TIME ZONE NOT NULL,
    performer_id VARCHAR(64) NOT NULL,
    recorded_at TIMESTAMP WITH TIME ZONE NOT NULL,
    status TEXT NOT NULL,
    amends_id VARCHAR(64),
    PRIMARY KEY (id),
    UNIQUE (id, facility_id),
    CHECK (version > 0),
    FOREIGN KEY(patient_id, facility_id) REFERENCES fos_patient (id, facility_id),
    UNIQUE (id, visit_id, patient_id, facility_id),
    FOREIGN KEY(visit_id, patient_id, facility_id) REFERENCES fos_visit (id, patient_id, facility_id),
    FOREIGN KEY(performer_id, facility_id) REFERENCES fos_membership (id, facility_id),
    FOREIGN KEY(amends_id, visit_id, patient_id, facility_id) REFERENCES fos_observation (id, visit_id, patient_id, facility_id)
);

CREATE INDEX ix_fos_observation_patient ON fos_observation (facility_id, patient_id, id);

CREATE TABLE fos_task (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    owner_id VARCHAR(64) NOT NULL,
    service TEXT NOT NULL,
    title TEXT NOT NULL,
    due_at TIMESTAMP WITH TIME ZONE NOT NULL,
    required BOOLEAN NOT NULL,
    status TEXT NOT NULL,
    completion_evidence TEXT,
    completed_at TIMESTAMP WITH TIME ZONE,
    PRIMARY KEY (id),
    UNIQUE (id, facility_id),
    CHECK (version > 0),
    FOREIGN KEY(patient_id, facility_id) REFERENCES fos_patient (id, facility_id),
    UNIQUE (id, visit_id, patient_id, facility_id),
    FOREIGN KEY(visit_id, patient_id, facility_id) REFERENCES fos_visit (id, patient_id, facility_id),
    FOREIGN KEY(owner_id, facility_id) REFERENCES fos_membership (id, facility_id)
);

CREATE INDEX ix_fos_task_patient ON fos_task (facility_id, patient_id, id);

CREATE TABLE fos_encounter (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    scope_id VARCHAR(64) NOT NULL,
    author_id VARCHAR(64) NOT NULL,
    status TEXT NOT NULL,
    started_at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (id, facility_id),
    CHECK (version > 0),
    FOREIGN KEY(patient_id, facility_id) REFERENCES fos_patient (id, facility_id),
    UNIQUE (id, visit_id, patient_id, facility_id),
    FOREIGN KEY(visit_id, patient_id, facility_id) REFERENCES fos_visit (id, patient_id, facility_id),
    FOREIGN KEY(author_id, facility_id) REFERENCES fos_membership (id, facility_id),
    FOREIGN KEY(scope_id, visit_id, patient_id, facility_id) REFERENCES fos_scope (id, visit_id, patient_id, facility_id)
);

CREATE INDEX ix_fos_encounter_patient ON fos_encounter (facility_id, patient_id, id);

CREATE TABLE fos_handoff (
    id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL,
    facility_id VARCHAR(64) NOT NULL,
    patient_id VARCHAR(64) NOT NULL,
    visit_id VARCHAR(64) NOT NULL,
    scope_id VARCHAR(64) NOT NULL,
    scope_version INTEGER NOT NULL,
    sender_id VARCHAR(64) NOT NULL,
    receiver_id VARCHAR(64) NOT NULL,
    summary TEXT NOT NULL,
    status TEXT NOT NULL,
    accepted_at TIMESTAMP WITH TIME ZONE,
    PRIMARY KEY (id),
    UNIQUE (id, facility_id),
    CHECK (version > 0),
    FOREIGN KEY(patient_id, facility_id) REFERENCES fos_patient (id, facility_id),
    UNIQUE (id, visit_id, patient_id, facility_id),
    FOREIGN KEY(visit_id, patient_id, facility_id) REFERENCES fos_visit (id, patient_id, facility_id),
    FOREIGN KEY(sender_id, facility_id) REFERENCES fos_membership (id, facility_id),
    FOREIGN KEY(receiver_id, facility_id) REFERENCES fos_membership (id, facility_id),
    FOREIGN KEY(scope_id, visit_id, patient_id, facility_id) REFERENCES fos_scope (id, visit_id, patient_id, facility_id)
);

CREATE INDEX ix_fos_handoff_patient ON fos_handoff (facility_id, patient_id, id);

ALTER TABLE fos_signed_note ADD FOREIGN KEY(author_id, facility_id) REFERENCES fos_membership (id, facility_id);

ALTER TABLE fos_sign_intent ADD FOREIGN KEY(visit_id, patient_id, facility_id) REFERENCES fos_visit (id, patient_id, facility_id);

ALTER TABLE fos_draft ADD FOREIGN KEY(visit_id, patient_id, facility_id) REFERENCES fos_visit (id, patient_id, facility_id);

ALTER TABLE fos_signed_note ADD FOREIGN KEY(patient_id, facility_id) REFERENCES fos_patient (id, facility_id);

ALTER TABLE fos_signed_note ADD FOREIGN KEY(amends_id, visit_id, patient_id, facility_id) REFERENCES fos_signed_note (id, visit_id, patient_id, facility_id);

ALTER TABLE fos_signed_note ADD FOREIGN KEY(encounter_id, visit_id, patient_id, facility_id) REFERENCES fos_encounter (id, visit_id, patient_id, facility_id);

ALTER TABLE fos_sign_intent ADD FOREIGN KEY(draft_id, visit_id, patient_id, facility_id) REFERENCES fos_draft (id, visit_id, patient_id, facility_id);

ALTER TABLE fos_sign_intent ADD FOREIGN KEY(author_id, facility_id) REFERENCES fos_membership (id, facility_id);

ALTER TABLE fos_draft ADD FOREIGN KEY(amends_id, visit_id, patient_id, facility_id) REFERENCES fos_signed_note (id, visit_id, patient_id, facility_id);

ALTER TABLE fos_signed_note ADD FOREIGN KEY(visit_id, patient_id, facility_id) REFERENCES fos_visit (id, patient_id, facility_id);

ALTER TABLE fos_draft ADD FOREIGN KEY(author_id, facility_id) REFERENCES fos_membership (id, facility_id);

ALTER TABLE fos_sign_intent ADD FOREIGN KEY(patient_id, facility_id) REFERENCES fos_patient (id, facility_id);

ALTER TABLE fos_draft ADD FOREIGN KEY(patient_id, facility_id) REFERENCES fos_patient (id, facility_id);

ALTER TABLE fos_sign_intent ADD FOREIGN KEY(scope_id, visit_id, patient_id, facility_id) REFERENCES fos_scope (id, visit_id, patient_id, facility_id);

ALTER TABLE fos_signed_note ADD FOREIGN KEY(intent_id, visit_id, patient_id, facility_id) REFERENCES fos_sign_intent (id, visit_id, patient_id, facility_id);

ALTER TABLE fos_draft ADD FOREIGN KEY(encounter_id, visit_id, patient_id, facility_id) REFERENCES fos_encounter (id, visit_id, patient_id, facility_id);

ALTER TABLE fos_signed_note ADD FOREIGN KEY(draft_id, visit_id, patient_id, facility_id) REFERENCES fos_draft (id, visit_id, patient_id, facility_id);

CREATE FUNCTION fos_reject_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
                      BEGIN RAISE EXCEPTION 'immutable facility clinical evidence'; END; $$;

CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_signed_note FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_signed_note FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation();

CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_observation FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_observation FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation();

CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_audit FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_audit FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation();

CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_receipt FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation();

CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_receipt FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation();
