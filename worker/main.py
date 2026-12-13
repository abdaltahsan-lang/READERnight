import contextlib
import hashlib
import logging
import os
import tempfile
import time
import boto3
import psycopg
from botocore.config import Config
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb as J
from analysis import analyze, image_from, png
from documents import Source

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
STORE = None
BUCKET = os.getenv("S3_BUCKET")
CAP = 96 * 1024 * 1024

def store():
    global STORE
    if STORE is None:
        STORE = boto3.client(
            "s3",
            region_name=os.getenv("AWS_REGION") or "us-east-1",
            endpoint_url=os.getenv("S3_ENDPOINT") or None,
            config=Config(signature_version="s3v4", s3={"addressing_style": "path" if os.getenv("S3_PATH_STYLE") == "1" else "auto"})
        )
    return STORE

def one(c, q, args=()):
    return c.execute(q, args).fetchone()

def many(c, q, args=()):
    return c.execute(q, args).fetchall()

def object_key(book, name):
    return f"books/{book}/{name}"

def put_asset(book, raw, ext, assets):
    name = hashlib.sha256(raw).hexdigest() + "." + ext
    if name not in assets:
        store().put_object(
            Bucket=BUCKET,
            Key=object_key(book, name),
            Body=raw,
            ContentType={"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp"}[ext],
            CacheControl="private, max-age=300"
        )
        assets[name] = len(raw)
    return name

def delete_many(keys):
    if keys:
        out = store().delete_objects(Bucket=BUCKET, Delete={"Objects": [{"Key": k} for k in keys], "Quiet": True})
        if out.get("Errors"):
            raise RuntimeError("Storage cleanup will be retried.")

def purge(book, keep):
    prefix = f"books/{book}/"
    for batch in store().get_paginator("list_objects_v2").paginate(Bucket=BUCKET, Prefix=prefix):
        keys = [x["Key"] for x in batch.get("Contents", []) if x["Key"][len(prefix):] not in keep]
        delete_many(keys)

def drop_tmp(book):
    try:
        store().delete_object(Bucket=BUCKET, Key=f"tmp/{book}")
    except Exception:
        pass

def cleanup(c, book):
    book_id = book["id"]
    keep = set()
    if book["state"] == "ready":
        if book["cover"]:
            keep.add(book["cover"])
        for page in many(c, "select art, panels from nr_pages where book=%s", (book_id,)):
            keep.add(page["art"])
            keep.update(p["art"] for p in page["panels"])
    purge(book_id, keep)
    drop_tmp(book_id)
    with c.transaction():
        if keep:
            c.execute("delete from nr_assets where book=%s and not(name=any(%s))", (book_id, list(keep)))
        else:
            c.execute("delete from nr_assets where book=%s", (book_id,))
        if book["state"] == "deleting":
            c.execute("delete from nr_books where id=%s", (book_id,))
        elif book["state"] == "failed":
            c.execute("delete from nr_pages where book=%s", (book_id,))
            c.execute("update nr_books set gc=false, done=0, cover=null where id=%s", (book_id,))
        else:
            c.execute("update nr_books set gc=false where id=%s", (book_id,))

def write_page(c, book, n, im, raw, ext, embedded, force=False, lang=None):
    book_id = book["id"]
    assets = {}
    art = put_asset(book_id, raw, ext, assets)
    mode = book["treatment"] if book["fmt"] == "pdf" else "comic"
    blocks, words, panels, warning = analyze(im, embedded, mode, lang or book["lang"], force)

    for panel in panels:
        x, y, X, Y = panel["box"]
        panel["art"] = put_asset(book_id, png(im.crop((x, y, X, Y))), "png", assets)

    cover = None
    if n == 1:
        thumb = im.copy()
        thumb.thumbnail((300, 440))
        cover = put_asset(book_id, png(thumb), "png", assets)

    body = "\n\n".join(b["t"] for b in blocks)
    transcript = " ".join(w["t"] for w in words)
    if transcript and transcript not in body:
        body += "\n\n" + transcript
    body = body.replace("\x00", "")

    with c.transaction():
        current = one(c, "select state from nr_books where id=%s for update", (book_id,))
        if not current or current["state"] == "deleting":
            raise InterruptedError()
        for name, size in assets.items():
            c.execute("insert into nr_assets(book, name, bytes) values(%s,%s,%s) on conflict do nothing", (book_id, name, size))
        used = one(c, "select coalesce(sum(a.bytes),0) as s from nr_assets a join nr_books b on b.id=a.book where b.owner=%s", (book["owner"],))["s"]
        if used > 1024 * 1024 * 1024:
            raise ValueError("Private library image limit of 1 GiB exceeded.")
        kind = "embedded" if embedded else "ocr"
        c.execute(
            """
            insert into nr_pages(book,n,w,h,art,kind,body,blocks,panels,words,warning)
            values(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
            on conflict(book,n) do update set
              w=excluded.w,h=excluded.h,art=excluded.art,kind=excluded.kind,body=excluded.body,
              blocks=excluded.blocks,panels=excluded.panels,words=excluded.words,warning=excluded.warning
            """,
            (book_id, n, im.width, im.height, art, kind, body, J(blocks), J(panels), J(words), warning)
        )
        c.execute("update nr_books set done=greatest(done,%s), cover=coalesce(%s, cover) where id=%s", (n, cover, book_id))

def process(c, book):
    book_id = book["id"]
    if book["attempts"] >= 5:
        raise ValueError("Processing stopped after repeated interruptions. Reimport a smaller or repaired file.")
    c.execute("update nr_books set state='processing', attempts=attempts+1 where id=%s and state!='deleting'", (book_id,))
    with tempfile.TemporaryDirectory() as directory:
        path = os.path.join(directory, "source")
        h = hashlib.sha256()
        size = 0
        obj = store().get_object(Bucket=BUCKET, Key=f"tmp/{book_id}")
        with contextlib.closing(obj["Body"]) as stream, open(path, "wb") as out:
            for part in iter(lambda: stream.read(1024 * 1024), b""):
                size += len(part)
                if size > CAP:
                    raise ValueError("File exceeds 96 MiB.")
                out.write(part)
                h.update(part)

        if size != book["input_bytes"]:
            raise ValueError("Uploaded file size changed.")
        source_hash = h.hexdigest()
        if book["digest"] and book["digest"] != source_hash:
            raise ValueError("Source changed during interrupted import.")
        try:
            c.execute("update nr_books set digest=%s where id=%s", (source_hash, book_id))
        except psycopg.errors.UniqueViolation:
            raise ValueError("This file is already in your library.")

        with contextlib.closing(Source(path, book["fmt"])) as source:
            c.execute(
                "update nr_books set total=%s, toc=%s, title=coalesce(nullif(%s,''), title), author=%s where id=%s",
                (source.total, J(source.toc), source.title, source.author, book_id)
            )
            existing = {r["n"] for r in many(c, "select n from nr_pages where book=%s", (book_id,))}
            for n in range(1, source.total + 1):
                if n in existing:
                    continue
                if one(c, "select state from nr_books where id=%s", (book_id,))["state"] == "deleting":
                    return
                image, raw, ext, blocks = source.page(n)
                try:
                    write_page(c, book, n, image, raw, ext, blocks)
                finally:
                    image.close()

            if not source.toc:
                toc = []
                seen = set()
                for page in many(c, "select n, blocks from nr_pages where book=%s order by n", (book_id,)):
                    for block in page["blocks"]:
                        title = block.get("t", "").strip()
                        if block.get("role") == "h" and title and title not in seen and len(toc) < 1000:
                            toc.append({"n": page["n"], "title": title, "level": 1})
                            seen.add(title)
                c.execute("update nr_books set toc=%s where id=%s", (J(toc), book_id))

        c.execute("update nr_books set state='ready', message='', gc=true where id=%s and state='processing'", (book_id,))

def retry_page(c, book, retry):
    n = retry["n"]
    page = one(c, "select * from nr_pages where book=%s and n=%s", (book["id"], n))
    try:
        obj = store().get_object(Bucket=BUCKET, Key=object_key(book["id"], page["art"]))
        with contextlib.closing(obj["Body"]) as stream:
            raw = stream.read()
        image, ext = image_from(raw)
        try:
            embedded = page["blocks"] if page["kind"] == "embedded" else []
            write_page(c, book, n, image, raw, ext, embedded, force=True, lang=retry["lang"])
        finally:
            image.close()
    except Exception:
        c.execute("update nr_pages set warning='Reanalysis failed. Previous page retained.' where book=%s and n=%s", (book["id"], n))
    with c.transaction():
        c.execute("delete from nr_retry where book=%s and n=%s", (book["id"], n))
        c.execute("update nr_books set gc=true where id=%s", (book["id"],))

def tick(c):
    c.execute("update nr_books set state='deleting', gc=true where state='upload' and created < now() - interval '30 minutes'")
    jobs = many(c, """
      select id from nr_books b
      where state in ('queued','processing','deleting') or gc
        or exists(select 1 from nr_retry where book=b.id)
      order by (state='deleting') desc, created
      limit 48
    """)
    for job in jobs:
        book_id = job["id"]
        if not one(c, "select pg_try_advisory_lock(hashtextextended(%s,71)) as ok", (str(book_id),))["ok"]:
            continue
        try:
            book = one(c, "select * from nr_books where id=%s", (book_id,))
            if not book:
                continue
            if book["state"] == "deleting" or book["gc"]:
                cleanup(c, book)
            elif book["state"] in ("queued", "processing"):
                try:
                    process(c, book)
                except InterruptedError:
                    pass
                except Exception as e:
                    logging.warning("Import %s failed: %s", book_id, type(e).__name__)
                    msg = str(e)[:220] if isinstance(e, ValueError) else "Could not process this file. Check its format and the worker logs."
                    c.execute("update nr_books set state='failed', message=%s, gc=true where id=%s and state!='deleting'", (msg, book_id))
            elif book["state"] == "ready":
                retry = one(c, "select * from nr_retry where book=%s order by n limit 1", (book_id,))
                if retry:
                    retry_page(c, book, retry)
            return True
        finally:
            c.execute("select pg_advisory_unlock(hashtextextended(%s,71))", (str(book_id),))
    return False

def loop():
    if not os.getenv("WORKER_DATABASE_URL"):
        raise SystemExit("WORKER_DATABASE_URL is required.")
    while True:
        try:
            with psycopg.connect(os.environ["WORKER_DATABASE_URL"], autocommit=True, row_factory=dict_row, prepare_threshold=None) as c:
                sweep = 0
                while True:
                    if time.monotonic() > sweep:
                        c.execute("delete from nr_limits where until_at < now() - interval '1 hour'")
                        c.execute("delete from nr_sessions where expires < now()")
                        sweep = time.monotonic() + 600
                    if not tick(c):
                        time.sleep(3)
        except Exception as e:
            logging.error("Worker reconnecting after %s", type(e).__name__)
            time.sleep(6)

if __name__ == "__main__":
    loop()