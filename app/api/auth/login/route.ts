import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { fail, json, messageOf } from "@/lib/http";
import { verifyPassword } from "@/lib/password";
import { SESSION_COOKIE, cookieOptions, createSessionToken } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: { username?: unknown; password?: unknown };
  try {
    body = (await req.json()) as { username?: unknown; password?: unknown };
  } catch {
    return fail("Send a username and a password.");
  }

  const username = typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!username || !password) return fail("Enter your username and password.");

  try {
    const sql = db();
    const rows = (await sql`
      SELECT id, username, password_hash
      FROM app_users
      WHERE lower(username) = lower(${username})
      LIMIT 1
    `) as Array<{ id: string; username: string; password_hash: string }>;

    const user = rows[0];
    if (!user) return fail("Wrong username or password.", 401);

    const result = await verifyPassword(password, user.password_hash);
    if (!result.ok) {
      if (result.reason === "unsupported") {
        return fail(
          "This account uses a password format the server cannot read. No changes were made.",
          500,
        );
      }
      if (result.reason === "unavailable") {
        return fail("Password checking is not available on this server.", 500);
      }
      return fail("Wrong username or password.", 401);
    }

    const { token, maxAge } = createSessionToken(user.id);
    cookies().set(SESSION_COOKIE, token, { ...cookieOptions, maxAge });
    return json({ user: { id: user.id, username: user.username } });
  } catch (error) {
    return fail(messageOf(error, "Could not sign in."), 500);
  }
}
