-- Cache a compressed display copy for each asset while preserving its original object or bytes.
ALTER TABLE nx_assets
  ADD COLUMN IF NOT EXISTS optimized_object_key TEXT;

CREATE INDEX IF NOT EXISTS nx_assets_optimized_object_key_idx
  ON nx_assets (optimized_object_key)
  WHERE optimized_object_key IS NOT NULL;
