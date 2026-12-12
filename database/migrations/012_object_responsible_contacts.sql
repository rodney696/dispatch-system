-- Responsible contacts belong to a specific service object, not only to the organization.
CREATE TABLE IF NOT EXISTS object_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  object_id uuid NOT NULL REFERENCES service_objects(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  position text,
  phone text,
  secondary_phone text,
  email text,
  notes text,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS object_contacts_object_idx
  ON object_contacts(object_id, is_primary DESC, full_name);
CREATE UNIQUE INDEX IF NOT EXISTS object_contacts_one_primary_idx
  ON object_contacts(object_id) WHERE is_primary = true;
INSERT INTO schema_migrations(version) VALUES ('012_object_responsible_contacts') ON CONFLICT DO NOTHING;
