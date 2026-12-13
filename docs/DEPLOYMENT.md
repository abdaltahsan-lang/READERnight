# Deployment guide

## Vercel

1. Import this repository.
2. Set the build command to `npm run build`.
3. Set the environment variables from `.env.example`.
4. Use a Preview Neon branch and preview storage bucket first.
5. Deploy.

## Neon

Run:

    DATABASE_URL="postgres://..." npm run migrate

Use a direct connection string for migrations and worker jobs. If your web app uses a pooled URL, use a separate direct URL for `WORKER_DATABASE_URL`.

## Object storage

The bucket must support:

- presigned POST uploads,
- presigned GET downloads,
- private objects,
- object listing and deletion by the worker.

Set CORS to allow your Vercel preview origin to POST uploads and read presigned GETs.

Example CORS shape:

[
  {
    "AllowedOrigins": ["https://your-preview.vercel.app"],
    "AllowedMethods": ["GET", "POST", "PUT"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 300
  }
]

## Worker

Deploy `worker/Dockerfile` as a long-running worker. It polls the database, processes queued imports, runs OCR and panel analysis, and cleans deleted files.

The web app can run without the worker, but imports will stay queued.

## Security notes

- Do not use production database or storage for preview testing.
- Do not expose `DATABASE_URL`, `WORKER_DATABASE_URL`, or storage secrets as public frontend variables.
- Rotate preview credentials after public testing.
- Keep bucket objects private.