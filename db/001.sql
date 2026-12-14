CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS nr_users(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),login text UNIQUE NOT NULL,pass text NOT NULL,
 prefs jsonb NOT NULL DEFAULT '{}',created timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS nr_sessions(token text PRIMARY KEY,owner uuid NOT NULL REFERENCES nr_users ON DELETE CASCADE,expires timestamptz NOT NULL);
CREATE INDEX IF NOT EXISTS nr_session_owner ON nr_sessions(owner);
CREATE TABLE IF NOT EXISTS nr_limits(k text PRIMARY KEY,hits integer NOT NULL,until_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS nr_books(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),owner uuid NOT NULL REFERENCES nr_users ON DELETE CASCADE,
 title text NOT NULL,author text NOT NULL DEFAULT '',fmt text NOT NULL,treatment text NOT NULL,lang text NOT NULL DEFAULT 'eng',
 input_bytes bigint NOT NULL,digest text,state text NOT NULL DEFAULT 'upload',message text NOT NULL DEFAULT '',
 total integer NOT NULL DEFAULT 0,done integer NOT NULL DEFAULT 0,attempts integer NOT NULL DEFAULT 0,
 cover text,toc jsonb NOT NULL DEFAULT '[]',pos jsonb NOT NULL DEFAULT '{}',writer uuid,seq bigint NOT NULL DEFAULT 0,
 finished boolean NOT NULL DEFAULT false,opened timestamptz,created timestamptz NOT NULL DEFAULT now(),gc boolean NOT NULL DEFAULT false);
ALTER TABLE nr_books ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'book';
ALTER TABLE nr_books ADD COLUMN IF NOT EXISTS settings jsonb NOT NULL DEFAULT '{}';
ALTER TABLE nr_books ADD COLUMN IF NOT EXISTS updated timestamptz NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS nr_library ON nr_books(owner,opened DESC);
CREATE INDEX IF NOT EXISTS nr_work ON nr_books(state,created);
CREATE UNIQUE INDEX IF NOT EXISTS nr_dedupe_v2 ON nr_books(owner,digest) WHERE digest IS NOT NULL AND state!='deleting';
CREATE TABLE IF NOT EXISTS nr_assets(book uuid NOT NULL REFERENCES nr_books ON DELETE CASCADE,name text NOT NULL,bytes bigint NOT NULL,PRIMARY KEY(book,name));
CREATE TABLE IF NOT EXISTS nr_pages(
 book uuid NOT NULL REFERENCES nr_books ON DELETE CASCADE,n integer NOT NULL CHECK(n>0),w integer NOT NULL,h integer NOT NULL,
 art text NOT NULL,kind text NOT NULL,body text NOT NULL,blocks jsonb NOT NULL DEFAULT '[]',panels jsonb NOT NULL DEFAULT '[]',
 words jsonb NOT NULL DEFAULT '[]',figures jsonb NOT NULL DEFAULT '[]',warning text NOT NULL DEFAULT '',PRIMARY KEY(book,n));
ALTER TABLE nr_pages ADD COLUMN IF NOT EXISTS figures jsonb NOT NULL DEFAULT '[]';
CREATE INDEX IF NOT EXISTS nr_page_search ON nr_pages USING gin(to_tsvector('simple',body));
CREATE TABLE IF NOT EXISTS nr_page_errors(
 book uuid NOT NULL REFERENCES nr_books ON DELETE CASCADE,n integer NOT NULL,message text NOT NULL,
 attempts integer NOT NULL DEFAULT 1,updated timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(book,n));
CREATE TABLE IF NOT EXISTS nr_retry(
 book uuid NOT NULL REFERENCES nr_books ON DELETE CASCADE,n integer NOT NULL,lang text NOT NULL,PRIMARY KEY(book,n));
CREATE TABLE IF NOT EXISTS nr_marks(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),book uuid NOT NULL REFERENCES nr_books ON DELETE CASCADE,
 pos jsonb NOT NULL,label text NOT NULL,created timestamptz NOT NULL DEFAULT now(),UNIQUE(book,pos));
CREATE TABLE IF NOT EXISTS nr_shelves(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),owner uuid NOT NULL REFERENCES nr_users ON DELETE CASCADE,name text NOT NULL,UNIQUE(owner,name));
CREATE TABLE IF NOT EXISTS nr_members(book uuid NOT NULL REFERENCES nr_books ON DELETE CASCADE,shelf uuid NOT NULL REFERENCES nr_shelves ON DELETE CASCADE,PRIMARY KEY(book,shelf));