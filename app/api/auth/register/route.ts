import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { fail, json, messageOf } from "@/lib/http";
import { hashPassword } from "@/lib/password";
import { SESSION_COOKIE, cookieOptions, createSessionToken } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const USERNAME = /^[a-zA-Z0-9_.-]{3,32}$/;

export async function POST(req: Request) {
  let body: { username?: unknown; password?: unknown };
  try {
    body = (await req.json()) as { username?: unknown; password?: unknown };
  } catch {
    return fail("Send a username and a password.");
  }

  const username = typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!USERNAME.test(username)) {
    return fail("Use 3 to 32 letters, numbers, dots, dashes or underscores.");
  }
  if (password.length < 8) {
    return fail("Use a password of at least 8 characters.");
  }
  if (password.length > 200) {
    return fail("That password is too long.");
  }

  try {
    const sql = db();
    const taken = (await sql`
      SELECT 1 FROM app_users WHERE lower(username) = lower(${username}) LIMIT 1
    `) as unknown[];
    if (taken.length > 0) {
      return fail("That username is taken.", 409);
    }

    let hash: string;
    try {
      hash = await hashPassword(password);
    } catch {
      return fail("Password hashing is not available on this server.", 500);
    }

    const rows = (await sql`
      INSERT INTO app_users (username, password_hash)
      VALUES (${username}, ${hash})
      RETURNING id, username
    `) as Array<{ id: string; username: string }>;
    const user = rows[0];
    if (!user) return fail("Could not create the account.", 500);

    const { token, maxAge } = createSessionToken(user.id);
    cookies().set(SESSION_COOKIE, token, { ...cookieOptions, maxAge });
    return json({ user }, { status: 201 });
  } catch (error) {
    return fail(messageOf(error, "Could not create the account."), 500);
  }
}
