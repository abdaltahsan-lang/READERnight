-- Additive only. Never alters app_users, app_documents or app_upload_parts.
CREATE TABLE IF NOT EXISTS nx_books (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  title          TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('text', 'comic')),
  page_count     INTEGER NOT NULL DEFAULT 0 CHECK (page_count >= 0),
  bookmarks      JSONB NOT NULL DEFAULT '[]'::jsonb,
  position       JSONB,
  last_opened_at TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
