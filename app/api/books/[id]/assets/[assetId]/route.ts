import { getCurrentUser } from "@/lib/auth";
import { isUuid, ownedBook } from "@/lib/books";
import { db } from "@/lib/db";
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
      SELECT mime, bytes
      FROM nx_assets
      WHERE id = ${params.assetId} AND book_id = ${book.id}
      LIMIT 1
    `) as Array<{ mime: string; bytes: Uint8Array }>;

    const asset = rows[0];
    if (!asset) return fail("Image not found.", 404);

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
