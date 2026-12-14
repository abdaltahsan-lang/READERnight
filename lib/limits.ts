// Site-wide limits aligned with the Neon Free project allowance.
const GIB = 1024 * 1024 * 1024;
const MIB = 1024 * 1024;

export const LIMITS = {
  /** Hard cap of stored pages in one book. */
  maxPagesPerBook: 1000,
  /** Shared storage ceiling for the whole Nightiex Neon project. */
  siteStorageLimitBytes: GIB,
  /** Headroom below Neon’s hard limit for indexes, metadata and growth. */
  storageReserveBytes: 64 * MIB,
  maxDatabaseBytes: GIB - 64 * MIB,
  /** Serializes uploads so concurrent users cannot pass the quota check together. */
  storageLockKey: 73120261214,
  /** Maximum size of a single stored image. */
  maxAssetBytes: 900 * 1024,
  /** Pages accepted in one upload request. Keep the body well below 4 MB. */
  maxPagesPerRequest: 4,
  /** Maximum image width before compression. */
  assetMaxWidth: 1100,
  /** WebP quality used for stored comic pages and figures. */
  assetQuality: 0.8,
} as const;
