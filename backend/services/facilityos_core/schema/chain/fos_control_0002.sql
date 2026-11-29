-- fos_control_0002: statements emitted by the frozen Alembic revision of the same name
-- (captured from alembic upgrade on PostgreSQL 16). Frozen: never edit; add a new revision.

CREATE TABLE fos_link_attempt (
    subject VARCHAR(64) NOT NULL,
    attempts INTEGER NOT NULL,
    window_started_at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (subject)
);
