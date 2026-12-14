import { NextResponse } from "next/server";
import { currentUser, db, uploadPageAsset } from "../../../lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ASSET = /^[a-f0-9]{64}\.(webp|jpg|png)$/i;
const TYPES = new Set(["image/webp", "image/jpeg", "image/png"]);
const MAX_BYTES = 1024 * 1024;

function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

function safeArray(value, limit) {
  return Array.isArray(value) ? value.slice(0, limit) : [];
}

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
      : [new URL(req.url).protocol + "//" + req.headers.get("host")];
    if (origin && !allowedOrigins.includes(origin)) {
      return NextResponse.json({ error: "Same-origin request required." }, { status: 403 });
    }

    const user = await currentUser(req);
    if (!user) fail("Please sign in.", 401);

    const form = await req.formData();
    const id = String(form.get("id") || "");
    const n = Number(form.get("n"));
    const name = String(form.get("name") || "");
    const width = Number(form.get("w"));
    const height = Number(form.get("h"));
    const metaText = String(form.get("meta") || "{}");
    const file = form.get("file");

    if (!UUID.test(id)) fail("Invalid book identifier.");
    if (!Number.isInteger(n) || n < 1 || n > 1000) fail("Invalid page number.");
    if (!ASSET.test(name)) fail("Invalid page image name.");
    if (!Number.isInteger(width) || !Number.isInteger(height) ||
      width < 1 || height < 1 || width > 12000 || height > 12000) fail("Invalid page dimensions.");
    if (metaText.length > 96 * 1024) fail("Page text data is too large.", 413);
    if (!file || typeof file.arrayBuffer !== "function" || !Number.isInteger(file.size)) {
      fail("A page image is required.");
    }
    if (file.size < 1 || file.size > MAX_BYTES) fail("Page images must be between 1 byte and 1 MiB.", 413);
    if (!TYPES.has(file.type)) fail("Unsupported image type.", 415);

    let meta;
    try { meta = JSON.parse(metaText); }
    catch { fail("Invalid page text data."); }
    if (!meta || typeof meta !== "object" || Array.isArray(meta)) fail("Invalid page text data.");

    const kind = meta.kind === "embedded" ? "embedded" : "ocr";
    const bodyText = typeof meta.body === "string" ? meta.body.replace(/\0/g, "").slice(0, 12000) : "";
    const blocks = safeArray(meta.blocks, 80)
      .map(item => ({
        t: String(item && item.t || "").replace(/\0/g, "").slice(0, 300),
        role: item && item.role === "h" ? "h" : "p"
      }))
      .filter(item => item.t);
    const words = safeArray(meta.words, 300)
      .filter(item => item && typeof item === "object")
      .map(word => ({
        t: String(word.t || "").slice(0, 120),
        confidence: Number.isFinite(Number(word.confidence)) ? Number(word.confidence) : 0,
        box: Array.isArray(word.box)
          ? word.box.slice(0, 4).map(value => Math.max(0, Math.min(12000, Math.round(Number(value) || 0))))
          : []
      }))
      .filter(word => word.t);
    const panels = safeArray(meta.panels, 48);
    const warning = typeof meta.warning === "string" ? meta.warning.slice(0, 500) : "";

    const sql = db();
    const [book] = await sql\`
      select id from nr_books
      where id = \${id} and owner = \${user.id}
        and state = 'processing' and total >= \${n}\`;
    if (!book) fail("Import not found or no longer active.", 404);

    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.length !== file.size || bytes.length > MAX_BYTES) fail("Uploaded page size did not match.");

    await uploadPageAsset(id, name, bytes, file.type);
    await sql.begin(async tx => {
      const [active] = await tx\`
        select id from nr_books
        where id = \${id} and owner = \${user.id}
          and state = 'processing' and total >= \${n}
        for update\`;
      if (!active) fail("Import is no longer active.", 409);

      await tx\`
        insert into nr_assets(book,name,bytes)
        values(\${id},\${name},\${bytes.length})
        on conflict(book,name) do update set bytes=excluded.bytes\`;
      await tx\`
        insert into nr_pages(book,n,w,h,art,kind,body,blocks,panels,words,warning)
        values(\${id},\${n},\${width},\${height},\${name},\${kind},\${bodyText},
          \${tx.json(blocks)},\${tx.json(panels)},\${tx.json(words)},\${warning})
        on conflict(book,n) do update set
          w=excluded.w,h=excluded.h,art=excluded.art,kind=excluded.kind,body=excluded.body,
          blocks=excluded.blocks,panels=excluded.panels,words=excluded.words,warning=excluded.warning\`;
      await tx\`
        update nr_books set
          done=(select count(*)::int from nr_pages where book=\${id}),
          cover=case when \${n}=1 then \${name} else cover end
        where id=\${id}\`;
    });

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