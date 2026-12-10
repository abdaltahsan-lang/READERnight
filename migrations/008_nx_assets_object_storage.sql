-- Move new comic image payloads to Neon Object Storage while keeping old bytea assets readable.
ALTER TABLE nx_assets ADD COLUMN IF NOT EXISTS object_key TEXT;
ALTER TABLE nx_assets ALTER COLUMN bytes DROP NOT NULL;
ALTER TABLE nx_assets
  ADD CONSTRAINT nx_assets_storage_location_check
  CHECK (bytes IS NOT NULL OR object_key IS NOT NULL);
CREATE INDEX IF NOT EXISTS nx_assets_object_key_idx
  ON nx_assets (object_key)
  WHERE object_key IS NOT NULL;
