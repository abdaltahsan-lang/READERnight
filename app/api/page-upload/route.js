import { NextResponse } from "next/server";
import { currentUser, db, uploadPageAsset } from "../../../lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ASSET = /^[a-f0-9]{64}\.(webp|jpg|png)$/i;
const TYPES = new Set(["image/webp", "image/jpeg", "image/png"]);
const MAX_BYTES = 1024 * 1024;

export async function POST(req) {
  try {
    const origin = req.headers.get("origin");
    const configuredOrigins = (process.env.APP_ORIGIN || "").split(",")
      .map(value => {
        try { return new URL(value.trim()).origin; }
        catch { return ""; }
      })
      .filter(Boolean);
    const allowedOrigins = configuredOrigins.length
      ? configuredOrigins
      : [`${new URL(req.url).protocol}//${req.headers.get("host")}`];
    if (origin && !allowedOrigins.includes(origin)) {
      return NextResponse.json({ error: "Same-origin request required." }, { status: 403 });
    }

    const user = await currentUser(req);
    if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

    const form = await req.formData();
    const id = String(form.get("id") || "");
    const n = Number(form.get("n"));
    const name = String(form.get("name") || "");
    const file = form.get("file");

    if (!UUID.test(id)) return NextResponse.json({ error: "Invalid book identifier." }, { status: 400 });
    if (!Number.isInteger(n) || n < 1 || n > 1000) return NextResponse.json({ error: "Invalid page number." }, { status: 400 });
    if (!ASSET.test(name)) return NextResponse.json({ error: "Invalid page image name." }, { status: 400 });
    if (!file || typeof file.arrayBuffer !== "function" || !Number.isInteger(file.size)) {
      return NextResponse.json({ error: "A page image is required." }, { status: 400 });
    }
    if (file.size < 1 || file.size > MAX_BYTES) {
      return NextResponse.json({ error: "Page images must be between 1 byte and 1 MiB." }, { status: 413 });
    }
    if (!TYPES.has(file.type)) return NextResponse.json({ error: "Unsupported image type." }, { status: 415 });

    const [book] = await db()`
      select id from nr_books
      where id = ${id} and owner = ${user.id}
        and state = 'processing' and total >= ${n}`;
    if (!book) return NextResponse.json({ error: "Import not found or no longer active." }, { status: 404 });

    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.length !== file.size || bytes.length > MAX_BYTES) {
      return NextResponse.json({ error: "Uploaded page size did not match." }, { status: 400 });
    }

    await uploadPageAsset(id, name, bytes, file.type);
    return NextResponse.json({ uploaded: true, page: n }, {
      headers: { "Cache-Control": "private, no-store" }
    });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error("page upload failed", { name: error.name, code: error.code });
    return NextResponse.json({
      error: error.status ? error.message : "Page upload failed. Check storage configuration and retry."
    }, { status, headers: { "Cache-Control": "private, no-store" } });
  }
}
