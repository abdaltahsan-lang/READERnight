# Nightiex

Nightiex is a mobile-first dark reader and private library for PDFs. You can keep
an original PDF unchanged, extract a separate reflowable text book, or import a
comic. Original PDFs remain available as downloadable files in your account.

## What it does

- **Scan to text.** PDF.js extracts line data in the browser. The reader rebuilds
  paragraphs, headings, bold and italic runs, tables and figures at render time, so
  the typography stays adjustable.
- **Scan to comic.** PDF pages or a set of images become small WebP pages. Speech
  bubbles and panel gaps are darkened on the device, so the settings stay adjustable.
- **Multi-upload.** Select many PDFs at once. Each PDF becomes its own book, with its
  own pages and bookmarks. A failed file does not stop the others.
- **Reading.** Continuous scroll or page-by-page swipe. Text can be paginated into
  screen-sized pages. Pages load in chunks.
- **Original PDF storage.** Save the exact uploaded PDF bytes in the private library and download the same file later.
- **Persistence.** Books, original PDFs, reading position, bookmarks and settings live in Postgres.
  A refresh or a new device keeps them.
- **Read a PDF without saving.** "Open a PDF to read" opens the PDF in the browser only.
  The viewer also offers "Save original PDF" or "Scan as book".
- **Settings.** Font, size, weight, line height, letter and word spacing, margins,
  alignment, theme, indents, reflow, hyphen rejoin, page numbers and dimmer, with a
  live demo box. Changes are a draft until **Done**; **Cancel** discards them.

## Stack

- Next.js (App Router) + TypeScript
- Plain CSS
- `@neondatabase/serverless` with plain SQL migrations (no ORM)
- PDF.js 3.11.174, loaded with a dynamic import in the browser only
- Google Fonts loaded on demand for the selected font only

## Run locally

```bash
npm install
cp .env.example .env.local   # fill in the two values
npm run migrate              # additive SQL, safe to run again
npm run dev
```

Open http://localhost:3000.

`npm run build` must pass. It does not need a database, because every database read
happens at request time.

## Environment variables

Names only. Never commit real values.

| Name             | What it is                                             |
| ---------------- | ------------------------------------------------------ |
| `DATABASE_URL`   | Neon branch or local Postgres URL used by the app       |
| `SESSION_SECRET` | 16+ character secret used to sign the session cookie    |

`public/pdf.worker.min.js` is the PDF.js worker copied from the installed package.
Keep it in the repo so the worker loads from the same origin.

## Migrations

Run in this order (the `npm run migrate` script sorts by file name):

1. `001_nx_books.sql` — `nx_books`
2. `002_nx_pages.sql` — `nx_pages`
3. `003_nx_assets.sql` — `nx_assets`
4. `004_nx_user_settings.sql` — `nx_user_settings`
5. `005_nx_books_user_index.sql` — index on `(user_id, updated_at)`
6. `006_nx_assets_book_index.sql` — index on `(book_id, page_no)`
7. `007_nx_pages_comic_index.sql` — index on `(book_id, page_no)`
8. `008_nx_saved_pdfs.sql` — private original PDF metadata and binary chunks

All migrations are additive: `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT
EXISTS`. They never alter or delete `app_users`, `app_documents` or
`app_upload_parts`, and no migration contains destructive SQL.

## Accounts

`app_users` already exists and is not modified. Login detects the stored hash by
prefix:

- `$2a$`, `$2b$`, `$2y$` → bcryptjs
- `$argon2…` → `@node-rs/argon2`

An unknown prefix fails with a clear message and no hash is logged. New accounts use
argon2id.

Sessions are signed with `SESSION_SECRET` and stored in an httpOnly, SameSite=Lax
cookie. `/home`, `/account` and `/read/*` require a session.

## Storage rules

- Original PDFs: `nx_saved_pdfs` stores ownership and metadata; `nx_saved_pdf_chunks`
  stores the exact PDF bytes in 3 MiB chunks. Uploads are limited to 96 MiB.
- Text books: `nx_pages.data` holds raw line data per page. Figures go to `nx_assets`.
- Comics: `nx_pages.data` holds width, height and the asset id; `nx_assets.bytes`
  holds the WebP page.
- Limits are in `lib/limits.ts`: 1000 pages per book, 150 MB stored images per user,
  900 KB per image, 4 pages per upload request, images resized to 1100 px wide at
  WebP quality 0.8.
- Request bodies stay well under the Vercel 4.5 MB limit: pages upload in batches of
  up to 4, images upload one at a time.

## Project layout

```
app/            routes: /, /login, /home, /account, /read/[id], /api/*
components/     UI, scanner sheet, reader, sheets, PDF viewer
lib/            db, auth, session, passwords, limits, settings, reader, scan
migrations/     additive SQL
public/         PDF.js worker
scripts/        migrate.mjs
```
