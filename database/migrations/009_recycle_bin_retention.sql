-- Reversible soft deletion and bounded retention for operational records.
ALTER TABLE clients
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE service_objects
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE tickets
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS clients_deleted_at_idx ON clients(deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS service_objects_deleted_at_idx ON service_objects(deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS tickets_deleted_at_idx ON tickets(deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS tickets_retention_idx ON tickets(completed_at) WHERE deleted_at IS NULL AND status IN ('completed','cancelled');

INSERT INTO system_settings(key,value)
VALUES ('retention_days','365'::jsonb)
ON CONFLICT(key) DO NOTHING;

-- Audit history is append-only. Application roles must never rewrite or erase it.
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log_is_append_only' USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS audit_log_immutable_update ON audit_log;
CREATE TRIGGER audit_log_immutable_update
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

INSERT INTO schema_migrations(version) VALUES ('009_recycle_bin_retention')
ON CONFLICT DO NOTHING;
