-- Keep audit entries immutable even if a user account is eventually removed.
ALTER TABLE audit_log DROP CONSTRAINT IF EXISTS audit_log_actor_user_id_fkey;
INSERT INTO schema_migrations(version) VALUES ('011_audit_actor_snapshot') ON CONFLICT DO NOTHING;
