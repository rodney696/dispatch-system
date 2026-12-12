ALTER TABLE clients ADD COLUMN IF NOT EXISTS deleted_was_active boolean;
ALTER TABLE service_objects ADD COLUMN IF NOT EXISTS deleted_was_active boolean;
INSERT INTO schema_migrations(version) VALUES ('010_trash_restore_state')
ON CONFLICT DO NOTHING;
