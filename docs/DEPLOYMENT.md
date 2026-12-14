# Deployment guide

## 1. Vercel web application

1. Connect this repository to the Nightiex Vercel project.
2. Use `npm run build`.
3. Configure the web environment variables from `.env.example`.
4. Use a dedicated preview Neon branch and private object-storage bucket for preview deployments.
5. Deploy the web application.

## 2. Neon database

Run the repository migrations against the intended database:

    DATABASE_URL="postgres://..." npm run migrate

Use a direct/unpooled Neon connection for worker jobs. Set `WORKER_DATABASE_URL` to that direct connection. The Vercel web app and OCR worker must point to the same Neon database branch.

The existing schema includes the import queue and per-page OCR retry queue. The OCR swap does not require deleting or rebuilding existing book/page rows.

## 3. Private object storage

The bucket must support:
- presigned POST uploads,
- presigned GET downloads,
- private objects,
- object listing and deletion by the worker.

Configure the web application with the private `S3_ENDPOINT`, `S3_BUCKET`, credentials and (when needed) `S3_PUBLIC_ENDPOINT`. Configure the worker with the same bucket, region, credentials and private endpoint. Do not use public bucket access.

Set CORS to allow the Vercel preview origin to POST uploads and read presigned GETs. Example CORS shape:

    [
      {
        "AllowedOrigins": ["https://your-preview.vercel.app"],
        "AllowedMethods": ["GET", "POST", "PUT"],
        "AllowedHeaders": ["*"],
        "ExposeHeaders": ["ETag"],
        "MaxAgeSeconds": 300
      }
    ]

## 4. OCR worker

Deploy the included `render.yaml` blueprint as a long-running Render background worker, or deploy `worker/Dockerfile` to another always-on Docker worker host.

Set these worker environment variables:
- `WORKER_DATABASE_URL` - direct connection to the same Neon branch used by Vercel.
- `S3_BUCKET`
- `AWS_REGION`
- `AWS_ACCESS_KEY_ID`
- `AWS_SECRET_ACCESS_KEY`
- `S3_ENDPOINT`
- `S3_PATH_STYLE`

The worker image installs Tesseract 5 plus English, Bengali and Japanese language data. It polls the import queue, processes uploaded PDFs/CBZ/images, writes page text and page assets, handles page-level OCR reanalysis jobs, and deletes temporary source uploads after processing.

**The worker is required.** The web app can accept an upload without it, but the book remains queued and OCR reanalysis does not run until the worker is online. The web app and worker must never be pointed at different databases or buckets.

## 5. Preview safety

- Use a disposable Neon branch and a separate private bucket for preview tests.
- Deploy a preview worker configured with those same preview resources.
- Do not point a preview worker at production data.
- Test a text PDF, scanned PDF, CBZ and page reanalysis before promoting the web app.
- Confirm page images, OCR text, bookmarks and reading positions remain available after processing.

## Security notes

- Do not expose `DATABASE_URL`, `WORKER_DATABASE_URL`, or storage secrets as public frontend variables.
- Keep buckets private.
- Rotate preview credentials after public testing.
