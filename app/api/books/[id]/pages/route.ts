import { getCurrentUser } from "@/lib/auth";
import { ownedBook } from "@/lib/books";
import { db } from "@/lib/db";
import { fail, json, messageOf } from "@/lib/http";
import { LIMITS } from "@/lib/limits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface IncomingPage {
  pageNo?: unknown;
  data?: unknown;
}

export async function GET(req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  const url = new URL(req.url);
  const from = Math.max(1, Number(url.searchParams.get("from") ?? "1") || 1);
  const to = Math.max(from, Number(url.searchParams.get("to") ?? String(from + 7)) || from + 7);
  if (to - from > 20) return fail("Ask for at most 20 pages at a time.");

  try {
    const book = await ownedBook(user.id, params.id);
    if (!book) return fail("Book not found.", 404);

    const sql = db();
    const rows = (await sql`
      SELECT page_no, data
      FROM nx_pages
      WHERE book_id = ${book.id} AND page_no >= ${from} AND page_no <= ${to}
      ORDER BY page_no ASC
    `) as Array<{ page_no: number; data: unknown }>;

    return json({
      pageCount: book.page_count,
      kind: book.kind,
      pages: rows.map((row) => ({ pageNo: row.page_no, data: row.data })),
    });
  } catch (error) {
    return fail(messageOf(error, "Could not load the pages."), 500);
  }
}

export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  let body: { pages?: IncomingPage[] };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return fail("Send the page data as JSON.");
  }

  const pages = Array.isArray(body.pages) ? body.pages : [];
  if (!pages.length) return fail("No pages to save.");
  if (pages.length > LIMITS.maxPagesPerRequest) {
    return fail(`Send at most ${LIMITS.maxPagesPerRequest} pages per request.`);
  }

  try {
    const book = await ownedBook(user.id, params.id);
    if (!book) return fail("Book not found.", 404);

    const cleaned: Array<{ pageNo: number; data: string }> = [];
    for (const page of pages) {
      const pageNo = typeof page.pageNo === "number" ? Math.floor(page.pageNo) : NaN;
      if (!Number.isFinite(pageNo) || pageNo < 1 || pageNo > book.page_count) {
        return fail("A page number is out of range.");
      }
      if (page.data === undefined || page.data === null || typeof page.data !== "object") {
        return fail("A page has no data.");
      }
      const encoded = JSON.stringify(page.data);
      if (encoded.length > 700_000) return fail("A page is too large to store.");
      cleaned.push({ pageNo, data: encoded });
    }

    const sql = db();
    for (const page of cleaned) {
      await sql`
        INSERT INTO nx_pages (book_id, page_no, data)
        VALUES (${book.id}, ${page.pageNo}, ${page.data}::jsonb)
        ON CONFLICT (book_id, page_no) DO UPDATE SET data = EXCLUDED.data
      `;
    }

    return json({ saved: cleaned.map((p) => p.pageNo) });
  } catch (error) {
    return fail(messageOf(error, "Could not save the pages."), 500);
  }
}
