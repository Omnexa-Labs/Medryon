-- fos_tenant_0010: statements emitted by the frozen Alembic revision of the same name
-- (captured from alembic upgrade on PostgreSQL 16). Frozen: never edit; add a new revision.

CREATE TABLE fos_heartbeat (
    component VARCHAR(32) NOT NULL,
    beat_at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (component)
);
