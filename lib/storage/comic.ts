import { createHash, createHmac } from "node:crypto";

const BUCKET = "comic-pages";

function config() {
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
  const endpoint = process.env.AWS_ENDPOINT_URL_S3;
  const region = process.env.AWS_REGION;
  if (!accessKeyId || !secretAccessKey || !endpoint || !region) {
    throw new Error("Comic object storage is not configured for this deployment.");
  }
  return { accessKeyId, secretAccessKey, endpoint: endpoint.replace(/\/$/, ""), region };
}

function awsEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) =>
    "%" + char.charCodeAt(0).toString(16).toUpperCase(),
  );
}

function hmac(key: Buffer, value: string): Buffer {
  return createHmac("sha256", key).update(value, "utf8").digest();
}

function presignedUrl(
  method: "GET" | "PUT" | "DELETE",
  objectKey: string,
  expires = 900,
): string {
  const cfg = config();
  const endpoint = new URL(cfg.endpoint);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const scope = dateStamp + "/" + cfg.region + "/s3/aws4_request";
  const canonicalUri =
    endpoint.pathname.replace(/\/$/, "") + "/" + awsEncode(BUCKET) + "/" +
    objectKey.split("/").map(awsEncode).join("/");

  const params: Array<[string, string]> = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", cfg.accessKeyId + "/" + scope],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(expires)],
    ["X-Amz-SignedHeaders", "host"],
  ];
  const query = params
    .map(([key, value]) => [awsEncode(key), awsEncode(value)] as const)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, value]) => key + "=" + value)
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

  const kDate = hmac(Buffer.from("AWS4" + cfg.secretAccessKey, "utf8"), dateStamp);
  const kRegion = hmac(kDate, cfg.region);
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");

  return cfg.endpoint + canonicalUri + "?" + query + "&X-Amz-Signature=" + signature;
}

export async function putComicObject(
  key: string,
  mime: string,
  body: Uint8Array,
): Promise<void> {
  const response = await fetch(presignedUrl("PUT", key), {
    method: "PUT",
    headers: {
      "Content-Type": mime,
      "Cache-Control": "private, max-age=518400, immutable",
    },
    body: body as unknown as BodyInit,
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error("Comic image storage rejected the upload (HTTP " + response.status + ").");
  }
}

/** Browser image URLs stay valid for the private cache lifetime. */
export function comicObjectUrl(key: string): string {
  return presignedUrl("GET", key, 604800);
}

export async function deleteComicObject(key: string): Promise<void> {
  const response = await fetch(presignedUrl("DELETE", key), {
    method: "DELETE",
    cache: "no-store",
  });
  if (!response.ok && response.status !== 404) {
    throw new Error("Could not remove a stored comic image (HTTP " + response.status + ").");
  }
}
