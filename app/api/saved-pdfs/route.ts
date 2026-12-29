import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { fail, json, messageOf } from "@/lib/http";
import {
  cleanPdfFilename,
  MAX_SAVED_PDF_BYTES,
  savedPdfChunkCount,
  type SavedPdf,
} from "@/lib/saved-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface SavedPdfListRow {
  id: string;
  filename: string;
  size_bytes: string | number;
  created_at: string;
  reader_book_id: string | null;
  has_cover: boolean;
  cover_width: number | null;
  cover_height: number | null;
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  try {
    const sql = db();
    const rows = (await sql`
      SELECT id, filename, size_bytes, created_at, reader_book_id,
             (cover_bytes IS NOT NULL) AS has_cover, cover_width, cover_height
      FROM nx_saved_pdfs
      WHERE user_id = ${user.id} AND is_complete = TRUE
      ORDER BY created_at DESC
      LIMIT 200
    `) as SavedPdfListRow[];
    const pdfs: SavedPdf[] = rows.map((row) => ({
      id: row.id,
      filename: row.filename,
      sizeBytes: Number(row.size_bytes),
      createdAt: row.created_at,
      readerBookId: row.reader_book_id,
      hasCover: row.has_cover,
      coverWidth: row.cover_width,
      coverHeight: row.cover_height,
    }));
    return json({ pdfs });
  } catch (error) {
    console.error("[Nightiex] saved PDF list failed", error);
    return fail(messageOf(error, "Could not load saved PDFs."), 500);
  }
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  let body: { filename?: unknown; sizeBytes?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return fail("Send a PDF filename and file size.");
  }

  const filename = cleanPdfFilename(body.filename);
  const sizeBytes = typeof body.sizeBytes === "number" ? Math.floor(body.sizeBytes) : NaN;
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 5 || sizeBytes > MAX_SAVED_PDF_BYTES) {
    return fail(`PDFs must be between 5 bytes and ${Math.round(MAX_SAVED_PDF_BYTES / (1024 * 1024))} MiB.`, 413);
  }

  try {
    const chunkCount = savedPdfChunkCount(sizeBytes);
    const sql = db();
    const rows = (await sql`
      INSERT INTO nx_saved_pdfs (user_id, filename, size_bytes, chunk_count)
      VALUES (${user.id}, ${filename}, ${sizeBytes}, ${chunkCount})
      RETURNING id
    `) as Array<{ id: string }>;
    if (!rows[0]) return fail("Could not create the saved PDF.", 500);
    return json({
      id: rows[0].id,
      chunkBytes: 3 * 1024 * 1024,
      chunkCount,
    }, { status: 201 });
  } catch (error) {
    console.error("[Nightiex] saved PDF create failed", error);
    return fail(messageOf(error, "Could not prepare this PDF for saving."), 500);
  }
}
