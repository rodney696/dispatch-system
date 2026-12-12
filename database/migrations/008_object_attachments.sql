CREATE TABLE IF NOT EXISTS object_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  object_id uuid NOT NULL REFERENCES service_objects(id) ON DELETE CASCADE,
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp','application/pdf')),
  file_size integer NOT NULL CHECK (file_size > 0 AND file_size <= 1048576),
  file_data bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS object_attachments_object_idx ON object_attachments(object_id,created_at);
INSERT INTO schema_migrations(version) VALUES ('008_object_attachments') ON CONFLICT DO NOTHING;
