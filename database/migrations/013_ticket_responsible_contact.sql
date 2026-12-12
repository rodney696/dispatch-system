ALTER TABLE tickets
  ADD COLUMN IF NOT EXISTS responsible_contact_id uuid
  REFERENCES object_contacts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS tickets_responsible_contact_idx
  ON tickets(responsible_contact_id) WHERE responsible_contact_id IS NOT NULL;
INSERT INTO schema_migrations(version) VALUES ('013_ticket_responsible_contact') ON CONFLICT DO NOTHING;
