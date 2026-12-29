import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { fail, json, messageOf } from "@/lib/http";
import { ownedSavedPdf } from "@/lib/saved-pdf-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_COVER_BYTES = 900 * 1024;

interface CoverRow {
  cover_bytes: Uint8Array | Buffer | null;
  cover_mime: string | null;
  cover_width: number | null;
  cover_height: number | null;
}

function imageTypeIsValid(bytes: Buffer, mime: string): boolean {
  if (mime === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8;
  if (mime === "image/webp") {
    return bytes.toString("ascii", 0, 4) === "RIFF"
      && bytes.toString("ascii", 8, 12) === "WEBP";
  }
  return false;
}

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  try {
    const sql = db();
    const rows = (await sql`
      SELECT cover_bytes, cover_mime
      FROM nx_saved_pdfs
      WHERE id = ${params.id} AND user_id = ${user.id} AND is_complete = TRUE
      LIMIT 1
    `) as CoverRow[];
    const cover = rows[0];
    if (!cover) return fail("Saved PDF not found.", 404);
    if (!cover.cover_bytes || !cover.cover_mime) return fail("PDF cover has not been generated yet.", 404);

    return new Response(new Uint8Array(cover.cover_bytes), {
      status: 200,
      headers: {
        "Content-Type": cover.cover_mime,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[Nightiex] saved PDF cover read failed", error);
    return fail(messageOf(error, "Could not load this PDF cover."), 500);
  }
}

export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  const mime = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (mime !== "image/webp" && mime !== "image/jpeg") {
    return fail("PDF covers must be WebP or JPEG images.", 415);
  }

  const url = new URL(req.url);
  const width = Number(url.searchParams.get("width"));
  const height = Number(url.searchParams.get("height"));
  if (
    !Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
    width < 1 || height < 1 || width > 3000 || height > 4200 ||
    width * height > 3_000_000
  ) {
    return fail("Invalid PDF cover dimensions.");
  }

  try {
    const body = Buffer.from(await req.arrayBuffer());
    if (!body.length || body.length > MAX_COVER_BYTES) {
      return fail("The PDF cover is empty or too large.", 413);
    }
    if (!imageTypeIsValid(body, mime)) return fail("The uploaded cover is not a valid image.", 415);

    const owned = await ownedSavedPdf(user.id, params.id);
    if (!owned || !owned.is_complete) return fail("Saved PDF not found.", 404);

    const sql = db();
    const rows = (await sql`
      UPDATE nx_saved_pdfs
      SET cover_bytes = ${body},
          cover_mime = ${mime},
          cover_width = ${width},
          cover_height = ${height},
          updated_at = now()
      WHERE id = ${params.id} AND user_id = ${user.id} AND is_complete = TRUE
      RETURNING id
    `) as Array<{ id: string }>;
    if (!rows.length) return fail("Saved PDF not found.", 404);
    return json({ saved: true, width, height });
  } catch (error) {
    console.error("[Nightiex] saved PDF cover save failed", error);
    return fail(messageOf(error, "Could not save this PDF cover."), 500);
  }
}
