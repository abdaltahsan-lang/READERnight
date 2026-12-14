import { db } from "./db";
import type { BookRow } from "./types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

export async function ownedBook(userId: string, bookId: string): Promise<BookRow | null> {
  if (!isUuid(bookId)) return null;
  const sql = db();
  const rows = (await sql`
    SELECT id, title, kind, page_count, bookmarks, position,
           last_opened_at, created_at, updated_at
    FROM nx_books
    WHERE id = ${bookId} AND user_id = ${userId}
    LIMIT 1
  `) as BookRow[];
  return rows[0] ?? null;
}

export async function userStoredBytes(userId: string): Promise<number> {
  const sql = db();
  const rows = (await sql`
    SELECT COALESCE(SUM(length(a.bytes)), 0)::bigint AS used
    FROM nx_assets a
    JOIN nx_books b ON b.id = a.book_id
    WHERE b.user_id = ${userId}
  `) as Array<{ used: string | number }>;
  return Number(rows[0]?.used ?? 0);
}

export async function databaseStoredBytes(): Promise<number> {
  const sql = db();
  const rows = (await sql`
    SELECT pg_database_size(current_database())::bigint AS used
  `) as Array<{ used: string | number }>;
  return Number(rows[0]?.used ?? 0);
}

export function cleanTitle(value: unknown, fallback = "Untitled"): string {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!text) return fallback;
  return text.slice(0, 300);
}
