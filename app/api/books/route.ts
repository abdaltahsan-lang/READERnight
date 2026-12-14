import { getCurrentUser } from "@/lib/auth";
import { cleanTitle } from "@/lib/books";
import { db } from "@/lib/db";
import { fail, json, messageOf } from "@/lib/http";
import { LIMITS } from "@/lib/limits";
import { toBook, type BookRow, type BookKind } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  try {
    const sql = db();
    const rows = (await sql`
      SELECT id, title, kind, page_count, bookmarks, position,
             last_opened_at, created_at, updated_at
      FROM nx_books
      WHERE user_id = ${user.id}
      ORDER BY COALESCE(last_opened_at, updated_at) DESC
    `) as BookRow[];
    return json({ books: rows.map(toBook) });
  } catch (error) {
    return fail(messageOf(error, "Could not load the library."), 500);
  }
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  let body: { title?: unknown; kind?: unknown; pageCount?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return fail("Send a title, a kind and a page count.");
  }

  const title = cleanTitle(body.title);
  const kind = body.kind === "comic" || body.kind === "text" ? (body.kind as BookKind) : null;
  const pageCount = typeof body.pageCount === "number" ? Math.floor(body.pageCount) : NaN;

  if (!kind) return fail("Pick Book (text) or Comic.");
  if (!Number.isFinite(pageCount) || pageCount < 1) return fail("The file has no pages.");
  if (pageCount > LIMITS.maxPagesPerBook) {
    return fail(`This book is too long. The limit is ${LIMITS.maxPagesPerBook} pages.`);
  }

  try {
    const sql = db();
    const rows = (await sql`
      INSERT INTO nx_books (user_id, title, kind, page_count)
      VALUES (${user.id}, ${title}, ${kind}, ${pageCount})
      RETURNING id, title, kind, page_count, bookmarks, position,
                last_opened_at, created_at, updated_at
    `) as BookRow[];
    const book = rows[0];
    if (!book) return fail("Could not create the book.", 500);
    return json({ book: toBook(book) }, { status: 201 });
  } catch (error) {
    console.error("[Nightiex] books POST failed", error);
    return fail(messageOf(error, "Could not create the book."), 500);
  }
}
