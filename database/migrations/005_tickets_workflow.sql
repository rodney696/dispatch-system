CREATE TABLE IF NOT EXISTS tickets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 ticket_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
 client_id uuid NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
 object_id uuid NOT NULL REFERENCES service_objects(id) ON DELETE RESTRICT,
 contact_id uuid REFERENCES client_contacts(id) ON DELETE SET NULL,
 source text NOT NULL CHECK(source IN ('phone','email','employee')),
 priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','urgent')),
 status text NOT NULL DEFAULT 'new' CHECK(status IN ('new','accepted','in_progress','waiting_equipment','completed','cancelled')),
 description text NOT NULL,
 dispatcher_comment text,
 assigned_to uuid REFERENCES users(id) ON DELETE SET NULL,
 created_by uuid NOT NULL REFERENCES users(id),
 equipment_required boolean NOT NULL DEFAULT false,
 equipment_received boolean NOT NULL DEFAULT false,
 result text,
 completed_at timestamptz,
 cancelled_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tickets_status_created_idx ON tickets(status,created_at DESC);
CREATE INDEX IF NOT EXISTS tickets_assignee_status_idx ON tickets(assigned_to,status,updated_at DESC);
CREATE INDEX IF NOT EXISTS tickets_object_idx ON tickets(object_id,created_at DESC);
CREATE TABLE IF NOT EXISTS ticket_comments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 ticket_id uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
 author_id uuid NOT NULL REFERENCES users(id),
 body text NOT NULL,
 is_internal boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ticket_comments_ticket_idx ON ticket_comments(ticket_id,created_at);
CREATE TABLE IF NOT EXISTS ticket_history (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 ticket_id uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
 actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
 action text NOT NULL,
 from_status text,
 to_status text,
 details jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ticket_history_ticket_idx ON ticket_history(ticket_id,created_at);
CREATE TABLE IF NOT EXISTS ticket_transfer_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 ticket_id uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
 from_user_id uuid NOT NULL REFERENCES users(id),
 to_user_id uuid NOT NULL REFERENCES users(id),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','rejected','cancelled')),
 created_at timestamptz NOT NULL DEFAULT now(),
 responded_at timestamptz,
 CHECK(from_user_id <> to_user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS ticket_transfer_one_pending_idx ON ticket_transfer_requests(ticket_id) WHERE status='pending';
CREATE TABLE IF NOT EXISTS notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 ticket_id uuid REFERENCES tickets(id) ON DELETE CASCADE,
 kind text NOT NULL,
 title text NOT NULL,
 body text NOT NULL DEFAULT '',
 read_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_unread_idx ON notifications(user_id,created_at DESC) WHERE read_at IS NULL;
INSERT INTO schema_migrations(version) VALUES ('005_tickets_workflow') ON CONFLICT DO NOTHING;
