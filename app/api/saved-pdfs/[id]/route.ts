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

export async function GET(req: Request, { params }: { params: { id: string } }) {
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
        "Content-Disposition": `${new URL(req.url).searchParams.get("inline") === "1" ? "inline" : "attachment"}; ${contentDisposition(pdf.filename).replace(/^attachment;\s*/, "")}`,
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


export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  let body: { readerBookId?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return fail("Send a reader book id or null.");
  }

  const readerBookId = body.readerBookId;
  if (readerBookId !== null && (typeof readerBookId !== "string" || !/^[0-9a-f-]{36}$/i.test(readerBookId))) {
    return fail("Invalid reader book id.");
  }

  try {
    const sql = db();
    if (readerBookId) {
      const owned = (await sql`
        SELECT id FROM nx_books
        WHERE id = ${readerBookId} AND user_id = ${user.id}
        LIMIT 1
      `) as Array<{ id: string }>;
      if (!owned.length) return fail("Reader book not found.", 404);
    }

    const rows = (await sql`
      UPDATE nx_saved_pdfs
      SET reader_book_id = ${readerBookId}
      WHERE id = ${params.id} AND user_id = ${user.id}
      RETURNING reader_book_id
    `) as Array<{ reader_book_id: string | null }>;
    if (!rows.length) return fail("Saved PDF not found.", 404);
    return json({ readerBookId: rows[0].reader_book_id });
  } catch (error) {
    console.error("[Nightiex] saved PDF reader link failed", error);
    return fail(messageOf(error, "Could not link this PDF to its reader copy."), 500);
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
