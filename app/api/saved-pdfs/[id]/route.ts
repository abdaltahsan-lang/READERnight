import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { fail, json, messageOf } from "@/lib/http";
import { SAVED_PDF_CHUNK_BYTES } from "@/lib/saved-pdf";
import { ownedSavedPdf } from "@/lib/saved-pdf-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function contentDisposition(filename: string): string {
  const fallback = filename.replace(/[^\x20-\x7e]|["\\;]/g, "_").slice(0, 120) || "document.pdf";
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (char) =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  try {
    const pdf = await ownedSavedPdf(user.id, params.id);
    if (!pdf || !pdf.is_complete) return fail("Saved PDF not found.", 404);

    const sql = db();
    const totalBytes = Number(pdf.size_bytes);
    let nextChunk = 0;
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (nextChunk >= pdf.chunk_count) {
          controller.close();
          return;
        }
        const chunkNo = nextChunk;
        try {
          const rows = (await sql`
            SELECT bytes
            FROM nx_saved_pdf_chunks
            WHERE pdf_id = ${pdf.id} AND chunk_no = ${chunkNo}
            LIMIT 1
          `) as Array<{ bytes: Uint8Array | Buffer }>;
          const bytes = rows[0]?.bytes;
          const expectedBytes = Math.min(
            SAVED_PDF_CHUNK_BYTES,
            totalBytes - chunkNo * SAVED_PDF_CHUNK_BYTES,
          );
          if (!bytes || bytes.byteLength !== expectedBytes) {
            controller.error(new Error("A saved PDF chunk is missing or damaged."));
            return;
          }
          controller.enqueue(new Uint8Array(bytes));
          nextChunk += 1;
        } catch (error) {
          controller.error(error);
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition(pdf.filename),
        "Content-Length": String(totalBytes),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[Nightiex] saved PDF download failed", error);
    return fail(messageOf(error, "Could not download this PDF."), 500);
  }
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  try {
    const sql = db();
    const rows = (await sql`
      DELETE FROM nx_saved_pdfs
      WHERE id = ${params.id} AND user_id = ${user.id}
      RETURNING id
    `) as Array<{ id: string }>;
    if (!rows.length) return fail("Saved PDF not found.", 404);
    return json({ deleted: true });
  } catch (error) {
    console.error("[Nightiex] saved PDF delete failed", error);
    return fail(messageOf(error, "Could not delete this saved PDF."), 500);
  }
}
