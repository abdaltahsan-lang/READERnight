import { getCurrentUser } from "@/lib/auth";
import { ownedBook } from "@/lib/books";
import { db } from "@/lib/db";
import { fail, json, messageOf } from "@/lib/http";
import type { Bookmark, BookRow } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  let body: { p?: unknown; l?: unknown; s?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return fail("Send a page and a line.");
  }

  const page = typeof body.p === "number" ? Math.floor(body.p) : NaN;
  const line = typeof body.l === "number" ? Math.max(0, Math.floor(body.l)) : 0;
  const excerpt = typeof body.s === "string" ? body.s.slice(0, 200) : "";

  if (!Number.isFinite(page) || page < 1) return fail("A page number is required.");

  try {
    const book = await ownedBook(user.id, params.id);
    if (!book) return fail("Book not found.", 404);
    if (page > book.page_count) return fail("That page is out of range.");

    const existing = book.bookmarks ?? [];
    const kept = existing.filter((b) => !(b.p === page && b.l === line));
    const next: Bookmark[] = [...kept, { p: page, l: line, s: excerpt }].sort(
      (a, b) => a.p - b.p || a.l - b.l,
    );

    const sql = db();
    const rows = (await sql`
      UPDATE nx_books
      SET bookmarks = ${JSON.stringify(next)}::jsonb, updated_at = now()
      WHERE id = ${book.id} AND user_id = ${user.id}
      RETURNING bookmarks, id, title, kind, page_count, position,
                last_opened_at, created_at, updated_at
    `) as BookRow[];

    const row = rows[0];
    if (!row) return fail("Book not found.", 404);
    return json({ bookmarks: row.bookmarks ?? [] });
  } catch (error) {
    return fail(messageOf(error, "Could not save the bookmark."), 500);
  }
}

export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  const url = new URL(req.url);
  const page = Math.floor(Number(url.searchParams.get("p") ?? "0"));
  const line = Math.max(0, Math.floor(Number(url.searchParams.get("l") ?? "0")));
  if (!Number.isFinite(page) || page < 1) return fail("A page number is required.");

  try {
    const book = await ownedBook(user.id, params.id);
    if (!book) return fail("Book not found.", 404);

    const next = (book.bookmarks ?? []).filter((b) => !(b.p === page && b.l === line));

    const sql = db();
    const rows = (await sql`
      UPDATE nx_books
      SET bookmarks = ${JSON.stringify(next)}::jsonb, updated_at = now()
      WHERE id = ${book.id} AND user_id = ${user.id}
      RETURNING bookmarks
    `) as Array<{ bookmarks: Bookmark[] }>;

    return json({ bookmarks: rows[0]?.bookmarks ?? [] });
  } catch (error) {
    return fail(messageOf(error, "Could not remove the bookmark."), 500);
  }
}
