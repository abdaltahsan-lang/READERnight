-- Additive only. One settings row per user.
CREATE TABLE IF NOT EXISTS nx_user_settings (
  user_id    UUID PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  settings   JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
