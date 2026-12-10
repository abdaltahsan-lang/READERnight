// Per-user and per-book limits. Keep small so a phone never has to hold much.

export const LIMITS = {
  /** Hard cap of stored pages in one book. */
  maxPagesPerBook: 1000,
  /** Maximum total stored asset bytes for one user (comic pages + figures). */
  maxUserStoredBytes: 150 * 1024 * 1024,
  /** Maximum size of a single stored image. */
  maxAssetBytes: 900 * 1024,
  /** Pages accepted in one upload request. Keep the body well below 4 MB. */
  maxPagesPerRequest: 4,
  /** Maximum image width before compression. */
  assetMaxWidth: 1100,
  /** WebP quality used for stored comic pages and figures. */
  assetQuality: 0.8,
} as const;
