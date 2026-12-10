import { getCurrentUser } from "@/lib/auth";
import { ownedBook, userStoredBytes } from "@/lib/books";
import { db } from "@/lib/db";
import { fail, json, messageOf } from "@/lib/http";
import { LIMITS } from "@/lib/limits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED = new Set(["image/webp", "image/jpeg"]);

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  const url = new URL(req.url);
  const pageNo = Math.floor(Number(url.searchParams.get("page") ?? "0"));
  const mime = (req.headers.get("content-type") ?? "").split(";")[0].trim();

  if (!Number.isFinite(pageNo) || pageNo < 1) return fail("A page number is required.");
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

    const used = await userStoredBytes(user.id);
    if (used + body.byteLength > LIMITS.maxUserStoredBytes) {
      return fail("Your storage is full. Delete a book to free space.", 413);
    }

    const sql = db();
    const rows = (await sql`
      INSERT INTO nx_assets (book_id, page_no, mime, bytes)
      VALUES (${book.id}, ${pageNo}, ${mime}, ${Buffer.from(body)})
      RETURNING id
    `) as Array<{ id: string }>;
    const asset = rows[0];
    if (!asset) return fail("Could not store the image.", 500);

    return json({ id: asset.id }, { status: 201 });
  } catch (error) {
    return fail(messageOf(error, "Could not store the image."), 500);
  }
}
