import { notFound } from "next/navigation";
import Reader from "@/components/reader/Reader";
import { requireUser } from "@/lib/auth";
import { ownedBook } from "@/lib/books";
import { db } from "@/lib/db";
import { mergeSettings } from "@/lib/settings";
import { toBook } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function ReadPage({ params }: { params: { id: string } }) {
  const user = await requireUser(`/read/${params.id}`);

  let row = null;
  try {
    row = await ownedBook(user.id, params.id);
  } catch {
    row = null;
  }
  if (!row) notFound();

  let stored: unknown = null;
  try {
    const sql = db();
    const rows = (await sql`
      SELECT settings FROM nx_user_settings WHERE user_id = ${user.id} LIMIT 1
    `) as Array<{ settings: unknown }>;
    stored = rows[0]?.settings ?? null;
  } catch {
    stored = null;
  }

  return <Reader book={toBook(row)} initialSettings={mergeSettings(stored)} />;
}
