-- FacilityOS control store schema at Alembic head fos_control_0003.
-- Generated 2026-11-14 by running the frozen Alembic chain (backend/services/facilityos_service/alembic)
-- on PostgreSQL 16 and dumping it with pg_dump --schema-only --no-owner --no-privileges.
-- Applied only to an empty database by facilityos-migrate; never edit it to change a schema.

CREATE TABLE public.alembic_version (
    version_num character varying(32) NOT NULL
);

CREATE TABLE public.erasure_fences (
    subject_id character varying(64) NOT NULL,
    request_id character varying(64),
    fenced_at timestamp with time zone NOT NULL
);

CREATE TABLE public.fos_context_grant (
    id character varying(64) NOT NULL,
    subject character varying(64) NOT NULL,
    authority_id character varying(64) NOT NULL,
    epoch integer NOT NULL,
    facility_id character varying(64) NOT NULL,
    membership_id character varying(64) NOT NULL,
    label character varying(160) NOT NULL,
    active boolean NOT NULL
);

CREATE TABLE public.fos_facility_context (
    handle_hash character varying(64) NOT NULL,
    grant_id character varying(64) NOT NULL,
    subject character varying(64) NOT NULL,
    session_id character varying(64),
    expires_at timestamp with time zone NOT NULL,
    revoked boolean NOT NULL
);

CREATE TABLE public.fos_link_attempt (
    subject character varying(64) NOT NULL,
    attempts integer NOT NULL,
    window_started_at timestamp with time zone NOT NULL
);

ALTER TABLE ONLY public.alembic_version
    ADD CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num);

ALTER TABLE ONLY public.erasure_fences
    ADD CONSTRAINT erasure_fences_pkey PRIMARY KEY (subject_id);

ALTER TABLE ONLY public.fos_context_grant
    ADD CONSTRAINT fos_context_grant_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fos_context_grant
    ADD CONSTRAINT fos_context_grant_subject_authority_id_membership_id_key UNIQUE (subject, authority_id, membership_id);

ALTER TABLE ONLY public.fos_facility_context
    ADD CONSTRAINT fos_facility_context_pkey PRIMARY KEY (handle_hash);

ALTER TABLE ONLY public.fos_link_attempt
    ADD CONSTRAINT fos_link_attempt_pkey PRIMARY KEY (subject);

CREATE INDEX ix_fos_context_grant_subject ON public.fos_context_grant USING btree (subject);

INSERT INTO public.alembic_version (version_num) VALUES ('fos_control_0003');
