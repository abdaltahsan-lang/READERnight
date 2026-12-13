import { NextResponse } from "next/server";
import { parseBody } from "../../../lib/server";
import { runAction } from "../../../lib/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req) {
  try {
    let tokenValue;
    const body = await parseBody(req);
    const data = await runAction(req, body, v => { tokenValue = v; });
    const res = NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
    if (tokenValue !== undefined) {
      const secure = (req.headers.get("x-forwarded-proto") || new URL(req.url).protocol.replace(":", "")) === "https";
      res.cookies.set("nr_session", tokenValue, {
        httpOnly: true,
        sameSite: "lax",
        secure,
        path: "/",
        maxAge: tokenValue ? 60 * 60 * 24 * 30 : 0
      });
    }
    return res;
  } catch (e) {
    const status = e.status || (e.code === "23505" ? 409 : 500);
    if (status >= 500) console.error("rpc failure", { name: e.name, code: e.code });
    return NextResponse.json(
      { error: e.status ? e.message : status === 409 ? "That entry already exists." : "Server error. Check configuration and logs." },
      { status, headers: { "Cache-Control": "private, no-store" } }
    );
  }
}