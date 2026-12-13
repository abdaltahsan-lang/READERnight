import postgres from "postgres";
import { readFile } from "node:fs/promises";

if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL first.");
const db = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });

try {
  const sql = await readFile(new URL("../db/001.sql", import.meta.url), "utf8");
  await db.begin(async tx => {
    await tx`select pg_advisory_xact_lock(784930201)`;
    await tx.unsafe(sql);
  });
  console.log("Nightiex schema installed.");
} finally {
  await db.end();
}