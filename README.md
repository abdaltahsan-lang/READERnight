# Nightiex Reader

Nightiex Reader is a private digital reading app for PDFs, scanned documents, image-based comics and CBZ archives.

## What is included

- Next.js application with private accounts, collections, bookmarks and saved reading positions.
- PDF text extraction when embedded text is available.
- Claude's server-side OCR implementation: a Python worker using Tesseract 5, OpenCV and PyMuPDF.
- English, Bengali and Japanese OCR language packs.
- OCR for scanned PDF pages and comic pages, including word boxes and comic panel association.
- Reprocessing of an existing page through the same server OCR worker.
- Search across extracted document text and comic dialogue.
- Private page-image storage; original import files are removed after the worker finishes.
- Vercel-ready web application and a long-running worker deployment blueprint.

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

## Local run

Requirements:
- Node.js 22
- Docker Compose

Create local credentials:

    python3 scripts/local.py

Start the full stack:

    docker compose up --build

Open:

    http://localhost:3000

The Compose stack includes the web app, database, private object storage and OCR worker. The worker installs Tesseract 5 and the English, Bengali and Japanese language packs.

## Local tests

Install JavaScript dependencies if running tests outside Docker:

    npm install

Run unit tests:

    npm test

Run Playwright smoke tests:

    npx playwright install
    npm run test:e2e

Create simple comic image fixtures:

    npm run fixtures

## Production deployment

Deploy the web application to Vercel and the long-running OCR worker separately using the included `render.yaml` blueprint (or another always-on Docker worker host).

The web app and worker must use the **same Neon database** and the **same private S3-compatible bucket**. Use a direct/unpooled Neon connection for `WORKER_DATABASE_URL`. The worker must be online for queued imports and page reanalysis to run; without it, uploads remain queued.

The original PDF or CBZ is uploaded only to private temporary storage. The worker extracts page images and text, runs OCR where needed, stores the page assets and OCR output, and removes the temporary original after processing.

## Environment variables

Web app:
- `DATABASE_URL` - Neon/Postgres connection string.
- `S3_BUCKET` - private bucket name.
- `AWS_REGION` - bucket region.
- `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` - private storage credentials.
- `S3_ENDPOINT` - optional private endpoint for MinIO/R2/etc.
- `S3_PUBLIC_ENDPOINT` - endpoint used for presigned uploads and downloads.
- `S3_PATH_STYLE` - set `1` for MinIO or path-style providers.
- `APP_ORIGIN` - canonical origin for same-origin JSON checks.

OCR worker:
- `WORKER_DATABASE_URL` - direct/unpooled connection to the same Neon database.
- `S3_BUCKET`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`.
- `S3_ENDPOINT` and `S3_PATH_STYLE` matching the web application's private storage configuration.

Do not expose database or storage secrets through `NEXT_PUBLIC_` variables.

## Storage model

Nightiex stores compressed page images, extracted text, OCR words/blocks, panel metadata, bookmarks and reading progress. The temporary source upload is removed after processing. Deleting a book removes its private assets and database records.

## Comic artwork policy

The full-page comic image is preserved. The app does not recolour, tint, stretch, remove speech bubbles or alter original pages. Panel crops are derived assets for panel reading only. If panel detection is uncertain, full-page reading remains the fallback.

## Known limits

- OCR accuracy depends on source quality, language, page layout and available worker CPU/memory.
- Panel detection is heuristic and can miss borderless, overlapping or highly irregular layouts.
- PDFs and CBZ imports are limited to 96 MiB and 1,000 pages.
- CBR and EPUB are not implemented.
- The worker must be running to process imports and page reanalysis. A worker outage leaves jobs queued until service resumes.

## Verification

After deploying, verify:
- registration and account data isolation,
- importing a selectable-text PDF,
- importing a scanned PDF,
- importing a CBZ or multiple comic images,
- English, Bengali and Japanese OCR,
- reprocessing an existing page,
- page jump, bookmarks and reading-position persistence,
- panel view and full-page view,
- dark and light themes,
- deletion cleanup and mobile layout.
