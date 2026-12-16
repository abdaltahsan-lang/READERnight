import { db } from "@/lib/db";

export interface SavedPdfRow {
  id: string;
  user_id: string;
  filename: string;
  size_bytes: string | number;
  chunk_count: number;
  is_complete: boolean;
  created_at: string;
}

export async function ownedSavedPdf(userId: string, pdfId: string): Promise<SavedPdfRow | null> {
  const sql = db();
  const rows = (await sql`
    SELECT id, user_id, filename, size_bytes, chunk_count, is_complete, created_at
    FROM nx_saved_pdfs
    WHERE id = ${pdfId} AND user_id = ${userId}
    LIMIT 1
  `) as SavedPdfRow[];
  return rows[0] ?? null;
}
