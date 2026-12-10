import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { fail, json, messageOf } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  try {
    const sql = db();
    const rows = (await sql`
      SELECT settings FROM nx_user_settings WHERE user_id = ${user.id} LIMIT 1
    `) as Array<{ settings: unknown }>;
    return json({ settings: rows[0]?.settings ?? null });
  } catch (error) {
    return fail(messageOf(error, "Could not load your settings."), 500);
  }
}

export async function PUT(req: Request) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);

  let body: { settings?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return fail("Send the settings as JSON.");
  }

  if (!body.settings || typeof body.settings !== "object") {
    return fail("Nothing to save.");
  }

  const encoded = JSON.stringify(body.settings);
  if (encoded.length > 4000) return fail("Those settings are too large.");

  try {
    const sql = db();
    await sql`
      INSERT INTO nx_user_settings (user_id, settings, updated_at)
      VALUES (${user.id}, ${encoded}::jsonb, now())
      ON CONFLICT (user_id)
      DO UPDATE SET settings = EXCLUDED.settings, updated_at = now()
    `;
    return json({ ok: true });
  } catch (error) {
    return fail(messageOf(error, "Could not save your settings."), 500);
  }
}
