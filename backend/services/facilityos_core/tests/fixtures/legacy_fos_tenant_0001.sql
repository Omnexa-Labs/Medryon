-- Synthetic rows in the shape of a tenant database at fos_tenant_0001 (no real person).
-- Used to prove that the Rust upgrade chain preserves and backfills existing records
-- exactly as the frozen Alembic chain does (expected values were produced by Alembic).
INSERT INTO fos_authority (id, epoch, active) VALUES ('legacy-synthetic-authority', 3, TRUE);
INSERT INTO fos_membership (id, version, facility_id, subject, role, service, active, on_duty,
                            practitioner_id, credential_reference, credential_version,
                            eligible_until, privileges) VALUES
  ('10000000-0000-4000-8000-000000000001', 1, 'aaaaaaaa-0000-4000-8000-000000000001',
   '20000000-0000-4000-8000-000000000001', 'clinician', 'outpatient', TRUE, TRUE,
   '30000000-0000-4000-8000-000000000001', 'SYNTHETIC-NOT-A-LICENSE', 'legacy-v1',
   '2030-01-01T00:00:00+00:00', '["note.sign", "visit.claim"]'),
  ('10000000-0000-4000-8000-000000000002', 2, 'aaaaaaaa-0000-4000-8000-000000000001',
   '20000000-0000-4000-8000-000000000002', 'nurse', 'maternity', FALSE, TRUE,
   NULL, NULL, NULL, NULL, '[]');
INSERT INTO fos_patient (id, version, facility_id, mrn, display_name, date_of_birth,
                         identity_certainty, chart_revision) VALUES
  ('40000000-0000-4000-8000-000000000001', 1, 'aaaaaaaa-0000-4000-8000-000000000001',
   'LEG-0001', 'Ámà  DEMO-test_x', '1990-01-01', 'patient_reported', 4),
  ('40000000-0000-4000-8000-000000000002', 3, 'aaaaaaaa-0000-4000-8000-000000000001',
   'LEG-0002', 'Straße Kofi', NULL, 'verified', 1),
  -- A facility known only from a patient record still receives its imported configuration.
  ('40000000-0000-4000-8000-000000000003', 1, 'bbbbbbbb-0000-4000-8000-000000000002',
   'LEG-0003', 'O''Brien, Síle', NULL, 'patient_reported', 1);
INSERT INTO fos_visit (id, version, facility_id, patient_id, service, reason, status,
                       registered_at, disposition) VALUES
  ('50000000-0000-4000-8000-000000000001', 2, 'aaaaaaaa-0000-4000-8000-000000000001',
   '40000000-0000-4000-8000-000000000001', 'dental', 'Synthetic legacy visit', 'active',
   '2026-01-05T09:00:00+00:00', NULL),
  ('50000000-0000-4000-8000-000000000002', 1, 'bbbbbbbb-0000-4000-8000-000000000002',
   '40000000-0000-4000-8000-000000000003', 'outpatient', 'Synthetic legacy visit', 'registered',
   '2026-01-06T09:00:00+00:00', NULL);
