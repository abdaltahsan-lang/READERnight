#!/usr/bin/env node
// Runs the additive SQL files in /migrations in name order.
// Usage: DATABASE_URL=... npm run migrate
import { readdir, readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { neon } from "@neondatabase/serverless";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");
const url = process.env.DATABASE_URL;

if (!url) {
  console.error("DATABASE_URL is not set. Nothing was run.");
  process.exit(1);
}

const sql = neon(url);
const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();

for (const file of files) {
  const text = await readFile(join(dir, file), "utf8");
  const statements = text
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.replace(/^\s*--.*$/gm, "").trim())
    .filter((s) => s.length > 0);

  for (const statement of statements) {
    try {
      await sql.query(statement, []);
      console.log("ok   " + file);
    } catch (error) {
      console.error("fail " + file);
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
  }
}

console.log("Migrations finished.");
