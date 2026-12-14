import postgres from "postgres";
import { readFile } from "node:fs/promises";

if (!process.env.DATABASE_URL) {
  throw new Error("Set DATABASE_URL to the intended preview database.");
}

const db = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
const migrations = [
  "../db/001.sql",
  "../db/003_retry_compatibility.sql"
];

try {
  await db.begin(async tx => {
    await tx`select pg_advisory_xact_lock(784930201)`;
    for (const path of migrations) {
      const sql = await readFile(new URL(path, import.meta.url), "utf8");
      await tx.unsafe(sql);
    }
  });
  console.log("Claude OCR additive schema migrations complete.");
} finally {
  await db.end();
}
