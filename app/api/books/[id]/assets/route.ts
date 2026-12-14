import { getCurrentUser } from "@/lib/auth";
import { ownedBook } from "@/lib/books";
import { db } from "@/lib/db";
import { fail, json, messageOf } from "@/lib/http";
import { LIMITS } from "@/lib/limits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED = new Set(["image/webp", "image/jpeg"]);
const STORAGE_FULL = "Nightiex has reached its shared Neon storage allowance. The site has a 1 GiB project limit; remove unused books or images to free space.";

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  const url = new URL(req.url);
  const pageNo = Math.floor(Number(url.searchParams.get("page") ?? "0"));
  const mime = (req.headers.get("content-type") ?? "").split(";")[0].trim();
  const assetKey = url.searchParams.get("assetKey");

  if (!Number.isFinite(pageNo) || pageNo < 1) return fail("A page number is required.");
  if (assetKey !== null && !/^[a-zA-Z0-9_-]{1,80}$/.test(assetKey)) return fail("Invalid asset key.");
  if (!ALLOWED.has(mime)) return fail("Images must be WebP or JPEG.", 415);

  try {
    const book = await ownedBook(user.id, params.id);
    if (!book) return fail("Book not found.", 404);
    if (pageNo > book.page_count) return fail("That page is out of range.");

    const body = new Uint8Array(await req.arrayBuffer());
    if (body.byteLength === 0) return fail("The image is empty.");
    if (body.byteLength > LIMITS.maxAssetBytes) {
      return fail("That image is too large. Compress it more.", 413);
    }

    // Include a conservative overhead allowance for TOAST and index growth.
    const estimatedBytes = Math.ceil(body.byteLength * 1.25);
    const sql = db();
    const rows = (await sql`
      WITH storage_lock AS MATERIALIZED (
        SELECT pg_advisory_xact_lock(${LIMITS.storageLockKey}::bigint)
      ),
      existing AS MATERIALIZED (
        SELECT a.id
        FROM nx_assets a
        CROSS JOIN storage_lock
        WHERE ${assetKey}::text IS NOT NULL
          AND a.book_id = ${book.id}
          AND a.page_no = ${pageNo}
          AND a.asset_key = ${assetKey}::text
        LIMIT 1
      ),
      current_usage AS MATERIALIZED (
        SELECT pg_database_size(current_database())::bigint AS used
        FROM storage_lock
        WHERE NOT EXISTS (SELECT 1 FROM existing)
      ),
      inserted AS (
        INSERT INTO nx_assets (book_id, page_no, mime, bytes, asset_key)
        SELECT ${book.id}, ${pageNo}, ${mime}, ${Buffer.from(body)}, ${assetKey}::text
        FROM current_usage
        WHERE current_usage.used + ${estimatedBytes} <= ${LIMITS.maxDatabaseBytes}
        RETURNING id
      )
      SELECT id FROM inserted
      UNION ALL
      SELECT id FROM existing
      LIMIT 1
    `) as Array<{ id: string }>;

    const asset = rows[0];
    if (!asset) return fail(STORAGE_FULL, 413);
    return json({ id: asset.id }, { status: 201 });
  } catch (error) {
    console.error("[Nightiex] assets POST failed", error);
    return fail(messageOf(error, "Could not store the image."), 500);
  }
}
