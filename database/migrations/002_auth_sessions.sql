CREATE TABLE IF NOT EXISTS user_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  csrf_token text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  user_agent text,
  ip_address inet
);

CREATE INDEX IF NOT EXISTS user_sessions_user_active_idx
  ON user_sessions(user_id, expires_at)
  WHERE revoked_at IS NULL;

INSERT INTO schema_migrations(version) VALUES ('002_auth_sessions')
ON CONFLICT DO NOTHING;
