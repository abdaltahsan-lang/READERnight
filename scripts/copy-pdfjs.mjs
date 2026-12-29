import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(import.meta.url);
const publicDir = resolve(process.cwd(), "public");

const assets = [
  ["pdfjs-dist/build/pdf.min.js", "pdf.min.js"],
  ["pdfjs-dist/build/pdf.worker.min.js", "pdf.worker.min.js"],
];

await mkdir(publicDir, { recursive: true });

for (const [source, filename] of assets) {
  const from = require.resolve(source);
  const to = resolve(publicDir, filename);
  await copyFile(from, to);
  process.stdout.write(`Copied ${source} -> public/${filename}\n`);
}
