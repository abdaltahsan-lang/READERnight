import HomeClient from "@/components/HomeClient";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { toBook, type Book, type BookRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: { scan?: string };
}) {
  const user = await requireUser("/home");

  let books: Book[] = [];
  let warning: string | undefined;

  try {
    const sql = db();
    const rows = (await sql`
      SELECT id, title, kind, page_count, bookmarks, position,
             last_opened_at, created_at, updated_at
      FROM nx_books
      WHERE user_id = ${user.id}
      ORDER BY COALESCE(last_opened_at, updated_at) DESC
    `) as BookRow[];
    books = rows.map(toBook);
  } catch {
    warning = "The library could not load. Check the database connection and try again.";
  }

  return (
    <HomeClient
      initialBooks={books}
      username={user.username}
      openScan={searchParams.scan === "1"}
      warning={warning}
    />
  );
}
