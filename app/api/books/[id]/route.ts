import { getCurrentUser } from "@/lib/auth";
import { cleanTitle, ownedBook } from "@/lib/books";
import { db } from "@/lib/db";
import { fail, json, messageOf } from "@/lib/http";
import { deleteComicObject } from "@/lib/storage/comic";
import { toBook, type BookRow } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  try {
    const book = await ownedBook(user.id, params.id);
    if (!book) return fail("Book not found.", 404);
    return json({ book: toBook(book) });
  } catch (error) {
    return fail(messageOf(error, "Could not load the book."), 500);
  }
}

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  let body: { title?: unknown; position?: unknown; lastOpenedAt?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return fail("Nothing to update.");
  }

  try {
    const existing = await ownedBook(user.id, params.id);
    if (!existing) return fail("Book not found.", 404);

    const sql = db();
    const title = body.title !== undefined ? cleanTitle(body.title, existing.title) : existing.title;

    let position = existing.position;
    if (body.position === null) {
      position = null;
    } else if (body.position && typeof body.position === "object") {
      const p = body.position as { p?: unknown; l?: unknown };
      if (typeof p.p === "number") {
        position = {
          p: Math.max(1, Math.min(existing.page_count, Math.floor(p.p))),
          l: typeof p.l === "number" ? Math.max(0, Math.floor(p.l)) : 0,
        };
      }
    }

    const touchOpened = body.lastOpenedAt === true;

    const rows = (await sql`
      UPDATE nx_books
      SET title = ${title},
          position = ${position ? JSON.stringify(position) : null}::jsonb,
          last_opened_at = ${touchOpened ? new Date().toISOString() : existing.last_opened_at}::timestamptz,
          updated_at = now()
      WHERE id = ${existing.id} AND user_id = ${user.id}
      RETURNING id, title, kind, page_count, bookmarks, position,
                last_opened_at, created_at, updated_at
    `) as BookRow[];

    const book = rows[0];
    if (!book) return fail("Book not found.", 404);
    return json({ book: toBook(book) });
  } catch (error) {
    return fail(messageOf(error, "Could not save the book."), 500);
  }
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  try {
    const existing = await ownedBook(user.id, params.id);
    if (!existing) return fail("Book not found.", 404);

    const sql = db();
    const assets = (await sql\`
      SELECT object_key
      FROM nx_assets
      WHERE book_id = \${existing.id} AND object_key IS NOT NULL
    \`) as Array<{ object_key: string }>;

    // Remove stored image objects before the database's ON DELETE CASCADE.
    for (let offset = 0; offset < assets.length; offset += 8) {
      await Promise.all(
        assets.slice(offset, offset + 8).map((asset) => deleteComicObject(asset.object_key)),
      );
    }
    await sql\`DELETE FROM nx_books WHERE id = \${existing.id} AND user_id = \${user.id}\`;
    return json({ ok: true });
  } catch (error) {
    return fail(messageOf(error, "Could not delete the book."), 500);
  }
}
