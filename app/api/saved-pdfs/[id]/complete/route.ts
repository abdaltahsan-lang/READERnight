import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { fail, json, messageOf } from "@/lib/http";
import { ownedSavedPdf } from "@/lib/saved-pdf-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ChunkSummary {
  chunk_count: number;
  first_chunk: Uint8Array | Buffer | null;
  total_bytes: string | number;
  first_no: number | null;
  last_no: number | null;
}

export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  try {
    const pdf = await ownedSavedPdf(user.id, params.id);
    if (!pdf) return fail("Saved PDF not found.", 404);
    if (pdf.is_complete) return json({ complete: true });

    const sql = db();
    const rows = (await sql`
      SELECT
        COUNT(*)::int AS chunk_count,
        COALESCE(SUM(octet_length(bytes)), 0)::bigint AS total_bytes,
        MIN(chunk_no)::int AS first_no,
        MAX(chunk_no)::int AS last_no,
        (SELECT bytes FROM nx_saved_pdf_chunks
          WHERE pdf_id = ${pdf.id} AND chunk_no = 0 LIMIT 1) AS first_chunk
      FROM nx_saved_pdf_chunks
      WHERE pdf_id = ${pdf.id}
    `) as ChunkSummary[];
    const summary = rows[0];
    const expectedCount = pdf.chunk_count;
    const expectedBytes = Number(pdf.size_bytes);
    const first = summary?.first_chunk ? Buffer.from(summary.first_chunk) : Buffer.alloc(0);
    const validHeader = first.subarray(0, Math.min(first.length, 1024)).includes(Buffer.from("%PDF-"));

    if (
      !summary ||
      summary.chunk_count !== expectedCount ||
      Number(summary.total_bytes) !== expectedBytes ||
      summary.first_no !== 0 ||
      summary.last_no !== expectedCount - 1 ||
      !validHeader
    ) {
      return fail("The PDF upload is incomplete or invalid. Retry the missing upload.", 409);
    }

    await sql`
      UPDATE nx_saved_pdfs
      SET is_complete = TRUE, updated_at = now()
      WHERE id = ${pdf.id} AND user_id = ${user.id} AND is_complete = FALSE
    `;
    return json({ complete: true, sizeBytes: expectedBytes, chunks: expectedCount });
  } catch (error) {
    console.error("[Nightiex] saved PDF completion failed", error);
    return fail(messageOf(error, "Could not finish saving this PDF."), 500);
  }
}
