import postgres from "postgres";
import { randomBytes, createHash, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import {
  S3Client, HeadObjectCommand, GetObjectCommand, PutObjectCommand,
  ListObjectsV2Command, DeleteObjectsCommand, DeleteObjectCommand
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";

const derive = promisify(scrypt);
let singleton;

export function db() {
  if (!singleton) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured.");
    singleton = postgres(process.env.DATABASE_URL, { prepare: false, max: 5, idle_timeout: 15, connect_timeout: 10 });
  }
  return singleton;
}

export function bad(message, status = 400) {
  const e = new Error(message);
  e.status = status;
  throw e;
}

export function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function trim(value, max, label = "Value") {
  if (typeof value !== "string") bad(`${label} is required.`);
  const out = value.trim().replace(/\0/g, "");
  if (!out || out.length > max) bad(`${label} must be 1-${max} characters.`);
  return out;
}

export function asUUID(value, label = "Identifier") {
  if (typeof value !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) bad(`${label} is invalid.`);
  return value;
}

export function asPass(value) {
  if (typeof value !== "string" || value.length < 12 || Buffer.byteLength(value) > 256) bad("Use a passphrase of at least 12 characters.");
  return value;
}

export async function hashPass(value) {
  const salt = randomBytes(16).toString("hex");
  const key = await derive(value, salt, 64);
  return `${salt}:${key.toString("hex")}`;
}

export async function passMatches(value, stored) {
  const [salt, hex] = String(stored || "").split(":");
  if (!salt || !hex) return false;
  const key = await derive(value, salt, 64);
  const expected = Buffer.from(hex, "hex");
  return key.length === expected.length && timingSafeEqual(key, expected);
}

export async function rate(key, max, seconds) {
  const sql = db();
  const [row] = await sql`
    insert into nr_limits(k, hits, until_at)
    values(${digest(key)}, 1, now() + make_interval(secs => ${seconds}))
    on conflict(k) do update set
      hits = case when nr_limits.until_at <= now() then 1 else nr_limits.hits + 1 end,
      until_at = case when nr_limits.until_at <= now() then excluded.until_at else nr_limits.until_at end
    returning hits`;
  if (row.hits > max) bad("Too many requests. Try again later.", 429);
}

export function sessionToken(req) {
  return req.cookies.get("nr_session")?.value || "";
}

export async function currentUser(req) {
  const raw = sessionToken(req);
  if (!/^[0-9a-f]{64}$/.test(raw)) return null;
  const [user] = await db()`
    select u.id, u.login, u.prefs
    from nr_sessions s join nr_users u on u.id = s.owner
    where s.token = ${digest(raw)} and s.expires > now()`;
  return user || null;
}

export async function createSession(tx, owner) {
  const token = randomBytes(32).toString("hex");
  await tx`insert into nr_sessions(token, owner, expires) values(${digest(token)}, ${owner}, now() + interval '30 days')`;
  return token;
}

export async function parseBody(req) {
  const type = req.headers.get("content-type") || "";
  if (!type.startsWith("application/json")) bad("JSON required.", 415);
  const text = await req.text();
  if (text.length > 64000) bad("Request too large.", 413);
  const origin = req.headers.get("origin");
  if (origin) {
    const configuredOrigins = (process.env.APP_ORIGIN || "").split(",")
      .map(value => {
        try { return new URL(value.trim()).origin; }
        catch { return ""; }
      })
      .filter(Boolean);
    const allowedOrigins = configuredOrigins.length
      ? configuredOrigins
      : [`${new URL(req.url).protocol}//${req.headers.get("host")}`];
    if (!allowedOrigins.includes(origin)) bad("Same-origin request required.", 403);
  }
  try {
    const body = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) bad("Object body required.");
    return body;
  } catch {
    bad("Invalid JSON.");
  }
}

function s3(publicEndpoint = false) {
  const endpoint = (publicEndpoint && process.env.S3_PUBLIC_ENDPOINT) || process.env.S3_ENDPOINT || undefined;
  return new S3Client({
    region: process.env.AWS_REGION || "us-east-1",
    endpoint,
    forcePathStyle: process.env.S3_PATH_STYLE === "1"
  });
}

function bucket() {
  if (!process.env.S3_BUCKET) throw new Error("S3_BUCKET is not configured.");
  return process.env.S3_BUCKET;
}

// Legacy temporary-PDF upload. Retained only for cleanup of older queued uploads.
export async function uploadForm(id, size) {
  return createPresignedPost(s3(true), {
    Bucket: bucket(),
    Key: `tmp/${id}`,
    Expires: 300,
    Conditions: [["content-length-range", size, size]]
  });
}

export async function uploadPageAsset(book, name, bytes, mime) {
  if (!/^[a-f0-9]{64}\.(webp|jpg|png)$/i.test(name)) bad("Invalid page asset name.");
  if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > 1024 * 1024) bad("Page image exceeds the 1 MiB limit.");
  if (!["image/webp", "image/jpeg", "image/png"].includes(mime)) bad("Unsupported page image type.");
  await s3(false).send(new PutObjectCommand({
    Bucket: bucket(),
    Key: `books/${book}/${name}`,
    Body: bytes,
    ContentType: mime,
    CacheControl: "private, max-age=300"
  }));
}

export async function verifyPageAsset(book, name, expectedBytes) {
  try {
    const result = await s3(false).send(new HeadObjectCommand({
      Bucket: bucket(),
      Key: `books/${book}/${name}`
    }));
    return Number(result.ContentLength || 0) === Number(expectedBytes);
  } catch (error) {
    if (error.$metadata?.httpStatusCode === 404) return false;
    throw error;
  }
}

export async function uploadedSize(id) {
  try {
    const out = await s3(false).send(new HeadObjectCommand({ Bucket: bucket(), Key: `tmp/${id}` }));
    return Number(out.ContentLength || 0);
  } catch (e) {
    if (e.$metadata?.httpStatusCode === 404) bad("Upload not found. Select the file again.", 409);
    throw e;
  }
}

export async function signedAsset(book, name) {
  return getSignedUrl(
    s3(true),
    new GetObjectCommand({ Bucket: bucket(), Key: `books/${book}/${name}` }),
    { expiresIn: 300 }
  );
}

// Immediate cleanup works without a background worker.
export async function deleteBookStorage(book) {
  const client = s3(false);
  let continuationToken;
  do {
    const page = await client.send(new ListObjectsV2Command({
      Bucket: bucket(),
      Prefix: `books/${book}/`,
      ContinuationToken: continuationToken
    }));
    const keys = (page.Contents || []).map(item => item.Key).filter(Boolean);
    if (keys.length) {
      await client.send(new DeleteObjectsCommand({
        Bucket: bucket(),
        Delete: { Objects: keys.map(Key => ({ Key })), Quiet: true }
      }));
    }
    continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (continuationToken);

  try {
    await client.send(new DeleteObjectCommand({ Bucket: bucket(), Key: `tmp/${book}` }));
  } catch {}
}

export function publicBook(row) {
  const { owner, digest: d, writer, seq, attempts, gc, ...safe } = row;
  return safe;
}