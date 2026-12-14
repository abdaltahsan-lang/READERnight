import { getCurrentUser } from "@/lib/auth";
import { databaseStoredBytes, userStoredBytes } from "@/lib/books";
import { db } from "@/lib/db";
import { fail, json, messageOf } from "@/lib/http";
import { LIMITS } from "@/lib/limits";
import { verifyPassword } from "@/lib/password";
import { SESSION_COOKIE } from "@/lib/session";
import { cookies } from "next/headers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  try {
    const sql = db();
    const rows = (await sql`
      SELECT kind, count(*)::int AS books, COALESCE(sum(page_count), 0)::int AS pages
      FROM nx_books
      WHERE user_id = ${user.id}
      GROUP BY kind
    `) as Array<{ kind: string; books: number; pages: number }>;
    const [storageBytes, userImageBytes] = await Promise.all([
      databaseStoredBytes(),
      userStoredBytes(user.id),
    ]);
    return json({
      storageBytes,
      userImageBytes,
      siteStorageLimitBytes: LIMITS.maxDatabaseBytes,
      neonProjectLimitBytes: LIMITS.siteStorageLimitBytes,
      storageReserveBytes: LIMITS.storageReserveBytes,
      counts: rows,
    });
  } catch (error) {
    return fail(messageOf(error, "Could not load your account."), 500);
  }
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  let body: { password?: unknown; confirm?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return fail("Enter your password to confirm.");
  }

  if (body.confirm !== "DELETE") return fail("Type DELETE to confirm.");
  const password = typeof body.password === "string" ? body.password : "";
  if (!password) return fail("Enter your password to confirm.");

  try {
    const sql = db();
    const rows = (await sql`
      SELECT password_hash FROM app_users WHERE id = ${user.id} LIMIT 1
    `) as Array<{ password_hash: string }>;
    if (!rows[0]) return fail("Account not found.", 404);

    const check = await verifyPassword(password, rows[0].password_hash);
    if (!check.ok) return fail("That password is not correct.", 403);

    // The nx_ tables cascade from app_users. Old app_documents rows are untouched.
    await sql`DELETE FROM app_users WHERE id = ${user.id}`;
    cookies().set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
    return json({ ok: true });
  } catch (error) {
    return fail(messageOf(error, "Could not delete the account."), 500);
  }
}
