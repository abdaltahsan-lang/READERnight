import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { fail, json, messageOf } from "@/lib/http";
import { LIMITS } from "@/lib/limits";
import { SAVED_PDF_CHUNK_BYTES } from "@/lib/saved-pdf";
import { ownedSavedPdf } from "@/lib/saved-pdf-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PUT(
  req: Request,
  { params }: { params: { id: string; chunkNo: string } },
) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  const chunkNo = Number(params.chunkNo);
  if (!Number.isSafeInteger(chunkNo) || chunkNo < 0) return fail("Invalid PDF chunk number.");
  if ((req.headers.get("content-type") ?? "").split(";")[0].trim() !== "application/octet-stream") {
    return fail("PDF chunks must use application/octet-stream.", 415);
  }

  try {
    const pdf = await ownedSavedPdf(user.id, params.id);
    if (!pdf) return fail("Saved PDF not found.", 404);
    if (pdf.is_complete) return fail("This PDF has already been saved.", 409);
    if (chunkNo >= pdf.chunk_count) return fail("PDF chunk is out of range.");

    const body = new Uint8Array(await req.arrayBuffer());
    const expectedBytes = Math.min(
      SAVED_PDF_CHUNK_BYTES,
      Number(pdf.size_bytes) - chunkNo * SAVED_PDF_CHUNK_BYTES,
    );
    if (body.byteLength !== expectedBytes) {
      return fail("PDF chunk length does not match the expected size.", 400);
    }
    if (chunkNo === 0 && !Buffer.from(body.slice(0, Math.min(body.length, 1024))).includes(Buffer.from("%PDF-"))) {
      return fail("The selected file does not have a valid PDF header.", 415);
    }

    const estimatedBytes = Math.ceil(body.byteLength * 1.25);
    const sql = db();
    const rows = (await sql`
      WITH storage_lock AS MATERIALIZED (
        SELECT pg_advisory_xact_lock(${LIMITS.storageLockKey}::bigint)
      ),
      existing AS MATERIALIZED (
        SELECT octet_length(bytes)::bigint AS old_bytes
        FROM nx_saved_pdf_chunks
        WHERE pdf_id = ${pdf.id} AND chunk_no = ${chunkNo}
      ),
      current_usage AS MATERIALIZED (
        SELECT pg_database_size(current_database())::bigint AS used
        FROM storage_lock
      ),
      upserted AS (
        INSERT INTO nx_saved_pdf_chunks (pdf_id, chunk_no, bytes)
        SELECT ${pdf.id}, ${chunkNo}, ${Buffer.from(body)}
        FROM current_usage
        WHERE current_usage.used
          - COALESCE((SELECT old_bytes FROM existing), 0)
          + ${estimatedBytes} <= ${LIMITS.maxDatabaseBytes}
        ON CONFLICT (pdf_id, chunk_no) DO UPDATE SET bytes = EXCLUDED.bytes
        RETURNING chunk_no
      )
      SELECT chunk_no FROM upserted
    `) as Array<{ chunk_no: number }>;

    if (!rows.length) {
      return fail("Nightiex storage is full. Delete unused saved PDFs or books to free space.", 413);
    }
    return json({ saved: chunkNo });
  } catch (error) {
    console.error("[Nightiex] saved PDF chunk upload failed", error);
    return fail(messageOf(error, "Could not save this part of the PDF."), 500);
  }
}
