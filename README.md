# Nightiex Reader

Nightiex Reader is a private digital reading app for PDFs, scanned documents, image-based comics and CBZ archives.

## What is included

- Next.js application.
- Account registration, login, logout and passphrase change.
- User-specific libraries, collections, bookmarks and reading progress.
- PDF extraction with embedded text when available.
- Browser-side Tesseract OCR fallback for scanned pages, including English, Bengali and Japanese.
- Comic page rendering without altering the original artwork.
- Content-aware comic panel detection using OpenCV heuristics.
- Comic OCR with extracted words associated with detected panels where possible.
- Search across extracted document text and comic dialogue.
- Exact reader-position persistence with conflict protection between open reader sessions.
- Local Docker setup with Postgres, MinIO, web app and worker.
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

- Docker with Compose
- Python 3
- Node 22 if you want to run tests outside Docker

Create local credentials:

    python3 scripts/local.py

Start the full stack:

    docker compose up --build

Open:

    http://localhost:3000

The first worker image build installs OCR language packs and Python imaging dependencies.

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

## Production preview deployment

Recommended preview architecture:

1. Create a dedicated Neon branch for preview.
2. Create a private S3-compatible bucket for preview.
3. Run the migration against the preview database:

       DATABASE_URL="..." npm run migrate

4. Deploy the Next.js app to Vercel.
5. Deploy `worker/Dockerfile` as a persistent worker on Render, Fly, Railway, ECS or another worker host.
6. Set the same database and storage variables on both Vercel and the worker.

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

Original uploaded PDFs are temporary. The worker stores:

- rendered page facsimiles,
- extracted text blocks,
- full comic page images,
- derived panel crops,
- OCR words,
- metadata,
- bookmarks,
- reading progress.

Deleting a book marks it for cleanup. The worker removes object-storage assets and database records.

## Comic artwork policy

The full-page comic image is preserved. The app does not recolour, tint, crop, stretch, remove speech bubbles, or alter original pages. Panel crops are derived assets for panel reading only. If panel detection is uncertain, full-page reading remains the fallback.

## Known limits

- Panel detection is heuristic and can miss borderless, overlapping or highly irregular layouts.
- OCR quality depends on installed language data and source image quality.
- Very large files should be split before importing.
- CBR and EPUB are not implemented.
- OCR runs in-browser using WebAssembly. Large imports use memory on the user's device, so processing is sequential and pages are compressed before upload.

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