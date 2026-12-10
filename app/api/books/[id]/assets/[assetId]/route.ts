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
      // Proxy the private object through this authenticated same-origin route.
      // The reader uses canvas pixel processing, which cannot read a
      // cross-origin image returned by a storage redirect.
      const stored = await fetch(comicObjectUrl(asset.object_key), {
        cache: "no-store",
      });
      if (!stored.ok || !stored.body) {
        console.error("Comic object download failed with HTTP", stored.status);
        return fail("The stored comic image could not be downloaded.", 502);
      }

      const headers = new Headers({
        "Content-Type": asset.mime,
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      });
      const length = stored.headers.get("content-length");
      if (length) headers.set("Content-Length", length);

      return new Response(stored.body, { headers });
    }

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
