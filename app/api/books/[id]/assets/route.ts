import { randomUUID } from "node:crypto";
import { getCurrentUser } from "@/lib/auth";
import { ownedBook } from "@/lib/books";
import { db } from "@/lib/db";
import { deleteComicObject, putComicObject } from "@/lib/storage/comic";
import { fail, json, messageOf } from "@/lib/http";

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

    const extension = mime === "image/webp" ? "webp" : "jpg";
    const objectKey = "books/" + book.id + "/" + pageNo + "/" + randomUUID() + "." + extension;
    await putComicObject(objectKey, mime, body);

    try {
      const sql = db();
      const rows = (await sql\`
        INSERT INTO nx_assets (book_id, page_no, mime, object_key)
        VALUES (\${book.id}, \${pageNo}, \${mime}, \${objectKey})
        RETURNING id
      \`) as Array<{ id: string }>;
      const asset = rows[0];
      if (!asset) throw new Error("Could not save the comic image record.");
      return json({ id: asset.id }, { status: 201 });
    } catch (error) {
      try {
        await deleteComicObject(objectKey);
      } catch {
        // Keep the original database error; an orphan can be cleaned up separately.
      }
      throw error;
    }
  } catch (error) {
    return fail(messageOf(error, "Could not store the image."), 500);
  }
}
