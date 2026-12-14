# Nightiex Reader

Nightiex Reader is a private digital reading app for PDFs, scanned documents, image-based comics and CBZ archives.

## What is included

- Next.js application.
- Account registration, login, logout and passphrase change.
- User-specific libraries, collections, bookmarks and reading progress.
- PDF extraction with embedded text when available.
- Browser-side Tesseract OCR fallback for scanned pages, including English, Bengali and Japanese.
- Comic page rendering without altering the original artwork.
- Browser OCR for scanned PDF pages and comic pages.
- Search across extracted document text and comic dialogue.
- Exact reader-position persistence with conflict protection between open reader sessions.
- Browser-side PDF rendering and OCR with direct page-by-page cloud storage.
- Vercel-ready web configuration.
- Imports are processed in the browser; no separate worker service is required.
- Neon/Postgres migration.
- Unit and smoke tests.

## Supported and unsupported files

Supported:

- PDF
- CBZ
- PNG
- JPEG
- WebP

Unsupported:

- EPUB
- CBR
- encrypted PDFs
- encrypted comic archives
- animated images

Unsupported formats are rejected instead of being shown as fake working features.

## Local run

Requirements:

- Node.js 22

Create local credentials:

    python3 scripts/local.py

Start the full stack:

    docker compose up --build

Open:

    http://localhost:3000

PDF rendering and OCR libraries load only when an import starts.

## Local tests

Install JavaScript dependencies if running tests outside Docker:

    npm install

Run unit tests:

    npm test

Run Playwright smoke test:

    npx playwright install
    npm run test:e2e

Create simple comic image fixtures:

    npm run fixtures

## Production deployment

1. Create a dedicated Neon branch and private S3-compatible bucket for the app.
2. Run the additive database migrations against that branch.
3. Set the web app's database and private storage variables in Vercel.
4. Deploy the Next.js application.

PDFs are processed in the browser. The original PDF is not uploaded; only compressed page images and extracted text are stored. No separate worker host is required.

## Environment variables

Web app:

- `DATABASE_URL` - Neon/Postgres connection string.
- `S3_BUCKET` - private bucket name.
- `AWS_REGION` - region, often `us-east-1` for S3-compatible stores.
- `AWS_ACCESS_KEY_ID` - storage access key.
- `AWS_SECRET_ACCESS_KEY` - storage secret.
- `S3_ENDPOINT` - optional private endpoint for MinIO/R2/etc.
- `S3_PUBLIC_ENDPOINT` - optional browser-accessible endpoint for presigned POST/GET.
- `S3_PATH_STYLE` - set `1` for MinIO or path-style providers.
- `APP_ORIGIN` - canonical origin for same-origin JSON checks.

Worker:

- `WORKER_DATABASE_URL` - direct/unpooled Postgres connection string.
- `S3_BUCKET`
- `AWS_REGION`
- `AWS_ACCESS_KEY_ID`
- `AWS_SECRET_ACCESS_KEY`
- `S3_ENDPOINT`
- `S3_PATH_STYLE`

Do not expose database or storage secrets through `NEXT_PUBLIC_` variables.

## Storage model

Original PDFs are processed locally and are never uploaded. Nightiex stores compressed page images, extracted text and OCR, metadata, bookmarks, and reading progress. Deleting a book immediately removes its private assets and database records.

## Comic artwork policy

The full-page comic image is preserved. The app does not recolour, tint, crop, stretch, remove speech bubbles, or alter original pages. Panel crops are derived assets for panel reading only. If panel detection is uncertain, full-page reading remains the fallback.

## Known limits

- Panel detection is heuristic and can miss borderless, overlapping or highly irregular layouts.
- OCR quality depends on browser CPU/memory, downloaded language data, and source image quality.
- PDFs are limited to 96 MiB and 1,000 pages; very large files should be split before importing.
- CBR and EPUB are not implemented.
- OCR runs in-browser using WebAssembly. Large imports use memory on the user's device, so pages are processed sequentially and compressed before upload.
- A stable internet connection is needed for the first download of PDF.js, Tesseract.js, and the selected OCR language data.

## Verification

This repository contains tests and local infrastructure, but deployment depends on your credentials. After deploying, verify:

- registration and login,
- user data isolation,
- importing a text PDF,
- importing a scanned PDF,
- importing a comic/CBZ,
- page jump beyond the first loaded pages,
- bookmark navigation,
- reading progress after reload,
- panel view and full-page view,
- dark and light themes,
- deletion cleanup,
- mobile layout.