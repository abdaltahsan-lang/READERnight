import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { fail, json, messageOf } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface Bookmark {
  p: number;
  s: string;
}

interface BookmarkRow {
  bookmarks: Bookmark[] | null;
  is_complete: boolean;
}

async function ownedBookmarks(userId: string, pdfId: string): Promise<BookmarkRow | null> {
  const sql = db();
  const rows = (await sql`
    SELECT bookmarks, is_complete
    FROM nx_saved_pdfs
    WHERE id = ${pdfId} AND user_id = ${userId}
    LIMIT 1
  `) as BookmarkRow[];
  return rows[0] ?? null;
}

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  try {
    const row = await ownedBookmarks(user.id, params.id);
    if (!row || !row.is_complete) return fail("Saved PDF not found.", 404);
    return json({ bookmarks: row.bookmarks ?? [] });
  } catch (error) {
    console.error("[Nightiex] saved PDF bookmarks read failed", error);
    return fail(messageOf(error, "Could not load PDF bookmarks."), 500);
  }
}

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  let body: { p?: unknown; s?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return fail("Send a PDF page number.");
  }

  const page = typeof body.p === "number" ? Math.floor(body.p) : NaN;
  const label = typeof body.s === "string" ? body.s.trim().slice(0, 120) : "";
  if (!Number.isSafeInteger(page) || page < 1) return fail("A valid PDF page number is required.");

  try {
    const row = await ownedBookmarks(user.id, params.id);
    if (!row || !row.is_complete) return fail("Saved PDF not found.", 404);

    const existing = Array.isArray(row.bookmarks) ? row.bookmarks : [];
    const next = [
      ...existing.filter((item) => Number(item.p) !== page),
      { p: page, s: label || `Page ${page}` },
    ].sort((a, b) => a.p - b.p);

    const sql = db();
    const updated = (await sql`
      UPDATE nx_saved_pdfs
      SET bookmarks = ${JSON.stringify(next)}::jsonb,
          updated_at = now()
      WHERE id = ${params.id} AND user_id = ${user.id} AND is_complete = TRUE
      RETURNING bookmarks
    `) as Array<{ bookmarks: Bookmark[] }>;
    if (!updated.length) return fail("Saved PDF not found.", 404);
    return json({ bookmarks: updated[0].bookmarks ?? [] });
  } catch (error) {
    console.error("[Nightiex] saved PDF bookmark save failed", error);
    return fail(messageOf(error, "Could not save this PDF bookmark."), 500);
  }
}

export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  const page = Math.floor(Number(new URL(req.url).searchParams.get("p") ?? "0"));
  if (!Number.isSafeInteger(page) || page < 1) return fail("A valid PDF page number is required.");

  try {
    const row = await ownedBookmarks(user.id, params.id);
    if (!row || !row.is_complete) return fail("Saved PDF not found.", 404);
    const existing = Array.isArray(row.bookmarks) ? row.bookmarks : [];
    const next = existing.filter((item) => Number(item.p) !== page);

    const sql = db();
    const updated = (await sql`
      UPDATE nx_saved_pdfs
      SET bookmarks = ${JSON.stringify(next)}::jsonb,
          updated_at = now()
      WHERE id = ${params.id} AND user_id = ${user.id} AND is_complete = TRUE
      RETURNING bookmarks
    `) as Array<{ bookmarks: Bookmark[] }>;
    if (!updated.length) return fail("Saved PDF not found.", 404);
    return json({ bookmarks: updated[0].bookmarks ?? [] });
  } catch (error) {
    console.error("[Nightiex] saved PDF bookmark delete failed", error);
    return fail(messageOf(error, "Could not remove this PDF bookmark."), 500);
  }
}
