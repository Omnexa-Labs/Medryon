-- fos_tenant_0014: explicit service destinations and retained handoff refusals.
-- Historical handoffs were restricted to the scope's own service. No grants change.
ALTER TABLE fos_handoff ADD COLUMN source_service text NOT NULL DEFAULT '';
ALTER TABLE fos_handoff ADD COLUMN target_service text NOT NULL DEFAULT '';
ALTER TABLE fos_handoff ADD COLUMN declined_at timestamptz;
ALTER TABLE fos_handoff ADD COLUMN decision_reason text NOT NULL DEFAULT '';
UPDATE fos_handoff h SET source_service = s.service, target_service = s.service
FROM fos_scope s WHERE s.id = h.scope_id AND s.facility_id = h.facility_id;
