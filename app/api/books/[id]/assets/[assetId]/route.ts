import { getCurrentUser } from "@/lib/auth";
import { isUuid, ownedBook } from "@/lib/books";
import { db } from "@/lib/db";
import { comicObjectUrl } from "@/lib/storage/comic";
import { fail, messageOf } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: { id: string; assetId: string } },
) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);
  if (!isUuid(params.assetId)) return fail("Image not found.", 404);

  try {
    const book = await ownedBook(user.id, params.id);
    if (!book) return fail("Book not found.", 404);

    const sql = db();
    const rows = (await sql`
      SELECT mime, bytes, object_key
      FROM nx_assets
      WHERE id = ${params.assetId} AND book_id = ${book.id}
      LIMIT 1
    `) as Array<{ mime: string; bytes: Uint8Array | null; object_key: string | null }>;

    const asset = rows[0];
    if (!asset) return fail("Image not found.", 404);

    if (asset.object_key) {
      // Keep authorization on our domain, then let the browser download the
      // private object directly. <img> supports cross-origin display; canvas
      // processing is intentionally not used for comic pages.
      return new Response(null, {
        status: 302,
        headers: {
          Location: comicObjectUrl(asset.object_key),
          "Cache-Control": "private, max-age=60",
          Vary: "Cookie",
        },
      });
    }

    // Backward compatibility for comics and figures stored in Postgres.
    if (!asset.bytes) return fail("Image data is missing.", 404);

    return new Response(asset.bytes as unknown as BodyInit, {
      headers: {
        "Content-Type": asset.mime,
        "Content-Length": String(asset.bytes.byteLength ?? asset.bytes.length),
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    });
  } catch (error) {
    return fail(messageOf(error, "Could not load the image."), 500);
  }
}
