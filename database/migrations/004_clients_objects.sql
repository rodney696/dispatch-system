CREATE TABLE IF NOT EXISTS clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_type text NOT NULL CHECK (client_type IN ('organization','individual')),
  name text NOT NULL,
  phone text,
  email text,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS clients_name_search_idx ON clients USING gin (to_tsvector('simple', name));
CREATE INDEX IF NOT EXISTS clients_active_name_idx ON clients(is_active, name);
CREATE TABLE IF NOT EXISTS client_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  position text,
  phone text,
  email text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS client_contacts_client_idx ON client_contacts(client_id, full_name);
CREATE TABLE IF NOT EXISTS service_objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  name text NOT NULL,
  address text NOT NULL,
  entrance text,
  floor text,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS service_objects_client_idx ON service_objects(client_id, is_active, name);
CREATE INDEX IF NOT EXISTS service_objects_address_idx ON service_objects USING gin (to_tsvector('simple', address));
INSERT INTO schema_migrations(version) VALUES ('004_clients_objects') ON CONFLICT DO NOTHING;
