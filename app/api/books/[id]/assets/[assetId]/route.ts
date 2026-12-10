import { getCurrentUser } from "@/lib/auth";
import { isUuid, ownedBook } from "@/lib/books";
import { db } from "@/lib/db";
import { comicObjectUrl, putComicObject } from "@/lib/storage/comic";
import { fail, messageOf } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DISPLAY_WIDTH = 1800;
const MINIMUM_SAVING_RATIO = 0.92;

export async function GET(
  _req: Request,
  { params }: { params: { id: string; assetId: string } },
) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.", 401);
  if (!isUuid(params.assetId)) return fail("Image not found.", 404);

  try {
    const book = await ownedBook(user.id, params.id);
    if (!book) return fail("Book not found.", 404);

    const sql = db();
    const rows = (await sql`
      SELECT mime, bytes, object_key, optimized_object_key
      FROM nx_assets
      WHERE id = ${params.assetId} AND book_id = ${book.id}
      LIMIT 1
    `) as Array<{
      mime: string;
      bytes: Uint8Array | null;
      object_key: string | null;
      optimized_object_key: string | null;
    }>;

    const asset = rows[0];
    if (!asset) return fail("Image not found.", 404);

    if (asset.object_key) {
      let deliveryKey = asset.optimized_object_key || asset.object_key;

      // Existing uploads get a smaller display copy on first view. The
      // original object is preserved and remains available in storage.
      if (!asset.optimized_object_key) {
        try {
          const sourceResponse = await fetch(comicObjectUrl(asset.object_key), {
            cache: "no-store",
          });
          if (!sourceResponse.ok) {
            throw new Error("Original image download returned HTTP " + sourceResponse.status);
          }

          const original = Buffer.from(await sourceResponse.arrayBuffer());
          const sharpModule = await import("sharp");
          const optimized = await sharpModule.default(original, { failOn: "none" })
            .rotate()
            .resize({
              width: DISPLAY_WIDTH,
              fit: "inside",
              withoutEnlargement: true,
            })
            // Resize and re-encode only. Do not mask or remove white regions.
            .webp({ quality: 86, effort: 4, smartSubsample: true })
            .toBuffer();

          if (optimized.byteLength < original.byteLength * MINIMUM_SAVING_RATIO) {
            deliveryKey = "optimized/" + book.id + "/" + params.assetId + ".webp";
            await putComicObject(deliveryKey, "image/webp", optimized);
          }

          const saved = (await sql`
            UPDATE nx_assets
            SET optimized_object_key = ${deliveryKey}
            WHERE id = ${params.assetId}
              AND book_id = ${book.id}
              AND optimized_object_key IS NULL
            RETURNING optimized_object_key
          `) as Array<{ optimized_object_key: string }>;

          if (saved[0]?.optimized_object_key) {
            deliveryKey = saved[0].optimized_object_key;
          } else {
            const current = (await sql`
              SELECT optimized_object_key
              FROM nx_assets
              WHERE id = ${params.assetId} AND book_id = ${book.id}
              LIMIT 1
            `) as Array<{ optimized_object_key: string | null }>;
            deliveryKey = current[0]?.optimized_object_key || deliveryKey;
          }
        } catch (optimizationError) {
          // A failed optional optimization must never make a comic unreadable.
          console.warn("Comic optimization skipped for asset", params.assetId, optimizationError);
          deliveryKey = asset.object_key;
        }
      }

      return new Response(null, {
        status: 302,
        headers: {
          Location: comicObjectUrl(deliveryKey),
          "Cache-Control": "private, max-age=3600",
          Vary: "Cookie",
        },
      });
    }

    // Backward compatibility for older image assets stored in Postgres.
    if (!asset.bytes) return fail("Image data is missing.", 404);

    return new Response(asset.bytes as unknown as BodyInit, {
      headers: {
        "Content-Type": asset.mime,
        "Content-Length": String(asset.bytes.byteLength ?? asset.bytes.length),
        "Cache-Control": "private, max-age=86400",
      },
    });
  } catch (error) {
    return fail(messageOf(error, "Could not load the image."), 500);
  }
}
