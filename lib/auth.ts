import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";
import { SESSION_COOKIE, readSessionToken } from "./session";

export interface CurrentUser {
  id: string;
  username: string;
  createdAt: string;
}

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const token = cookies().get(SESSION_COOKIE)?.value;
  const userId = readSessionToken(token);
  if (!userId) return null;

  try {
    const sql = db();
    const rows = (await sql`
      SELECT id, username, created_at
      FROM app_users
      WHERE id = ${userId}
      LIMIT 1
    `) as Array<{ id: string; username: string; created_at: string }>;
    const row = rows[0];
    if (!row) return null;
    return { id: row.id, username: row.username, createdAt: row.created_at };
  } catch {
    return null;
  }
}

export async function requireUser(nextPath?: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect(nextPath ? `/login?next=${encodeURIComponent(nextPath)}` : "/login");
  }
  return user;
}

/** Safe relative path for post-login redirects. */
export function safeNext(value: string | null | undefined, fallback = "/home"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return fallback;
  return value;
}
