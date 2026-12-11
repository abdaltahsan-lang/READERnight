import { createHash, createHmac } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import sharp from "sharp";

const ENABLED = process.env.NIGHTIEX_HD_MIGRATION === "1";
if (!ENABLED) {
  console.log("[HD migration] Disabled; normal builds do not process comic assets.");
  process.exit(0);
}

const DATABASE_URL = process.env.DATABASE_URL;
const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
const endpointValue = process.env.AWS_ENDPOINT_URL_S3;
const region = process.env.AWS_REGION;
if (!DATABASE_URL || !accessKeyId || !secretAccessKey || !endpointValue || !region) {
  throw new Error("[HD migration] Required database or object-storage configuration is missing.");
}

const BUCKET = "comic-pages";
const PREFIX = "optimized-hd-v1/";
const MAX_EDGE = 1600;
const QUALITY = 82;
const CONCURRENCY = 4;
const endpoint = new URL(endpointValue.replace(/\/$/, ""));
const sql = neon(DATABASE_URL);

function encode(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) =>
    "%" + char.charCodeAt(0).toString(16).toUpperCase(),
  );
}
function hmac(key, value) {
  return createHmac("sha256", key).update(value, "utf8").digest();
}
function signedUrl(method, key, expires = 900) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const scope = dateStamp + "/" + region + "/s3/aws4_request";
  const canonicalUri =
    endpoint.pathname.replace(/\/$/, "") + "/" + encode(BUCKET) + "/" +
    key.split("/").map(encode).join("/");
  const params = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", accessKeyId + "/" + scope],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(expires)],
    ["X-Amz-SignedHeaders", "host"],
  ];
  const query = params
    .map(([k, v]) => [encode(k), encode(v)])
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([k, v]) => k + "=" + v)
    .join("&");
  const canonicalRequest = [
    method,
    canonicalUri,
    query,
    "host:" + endpoint.host.toLowerCase() + "\n",
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    createHash("sha256").update(canonicalRequest).digest("hex"),
  ].join("\n");
  const kDate = hmac(Buffer.from("AWS4" + secretAccessKey, "utf8"), dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");
  return endpointValue.replace(/\/$/, "") + canonicalUri + "?" + query + "&X-Amz-Signature=" + signature;
}
function byteaToBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (typeof value === "string" && value.startsWith("\\x")) return Buffer.from(value.slice(2), "hex");
  if (typeof value === "string") return Buffer.from(value, "base64");
  throw new Error("Unsupported legacy image byte format.");
}
async function readOriginal(row) {
  if (row.object_key) {
    const response = await fetch(signedUrl("GET", row.object_key), { cache: "no-store" });
    if (!response.ok) throw new Error("Original storage download failed: HTTP " + response.status);
    return Buffer.from(await response.arrayBuffer());
  }
  if (row.bytes) return byteaToBuffer(row.bytes);
  throw new Error("Asset has no source image.");
}
async function saveOptimized(key, bytes) {
  const response = await fetch(signedUrl("PUT", key), {
    method: "PUT",
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "private, max-age=518400, immutable",
    },
    body: bytes,
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Optimized upload failed: HTTP " + response.status);
}

const rows = await sql`
  SELECT id, book_id, object_key, bytes, optimized_object_key
  FROM nx_assets
  WHERE object_key IS NOT NULL OR bytes IS NOT NULL
  ORDER BY book_id, id
`;
const pending = rows.filter((row) => !row.optimized_object_key?.startsWith(PREFIX));
console.log("[HD migration] Assets:", rows.length, "pending:", pending.length,
  "target:", MAX_EDGE + "px / WebP q" + QUALITY);

let cursor = 0;
let completed = 0;
let failed = 0;
const failures = [];
async function worker() {
  while (true) {
    const index = cursor++;
    if (index >= pending.length) return;
    const row = pending[index];
    try {
      const original = await readOriginal(row);
      const display = await sharp(original, { failOn: "none" })
        .rotate()
        .resize({
          width: MAX_EDGE,
          height: MAX_EDGE,
          fit: "inside",
          withoutEnlargement: true,
        })
        // Resize and re-encode only; no masks, thresholding, or white-area removal.
        .webp({ quality: QUALITY, effort: 5, smartSubsample: true })
        .toBuffer();

      const key = PREFIX + row.book_id + "/" + row.id + ".webp";
      await saveOptimized(key, display);
      await sql`
        UPDATE nx_assets
        SET optimized_object_key = ${key}
        WHERE id = ${row.id}
      `;
      completed++;
      if (completed % 20 === 0 || completed === pending.length) {
        console.log("[HD migration] Completed", completed, "/", pending.length,
          "source bytes:", original.length, "latest display bytes:", display.length);
      }
    } catch (error) {
      failed++;
      failures.push(String(row.id) + ": " + (error instanceof Error ? error.message : String(error)));
      console.error("[HD migration] Asset failed:", row.id, failures[failures.length - 1]);
    }
  }
}
await Promise.all(Array.from({ length: Math.min(CONCURRENCY, pending.length) }, () => worker()));
console.log("[HD migration] Finished. Success:", completed, "failed:", failed,
  "of", pending.length, "pending assets.");
if (failed) console.error("[HD migration] Failed asset IDs:", failures.join(" | "));
