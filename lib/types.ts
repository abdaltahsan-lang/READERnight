// Shared types. These mirror the prototype's data shapes.

/** [text, flags]. Bit 1 = bold, bit 2 = italic. */
export type RawRun = [string, number];

/** One extracted text line, exactly like the prototype builds in RAW. */
export interface RawLine {
  t: string;
  y: number;
  h: number;
  x0?: number | null;
  x1: number;
  r: RawRun[];
  i: number;
  cs?: string[] | null;
}

export type RawPage = RawLine[];

/** A figure placed after a given line index on the page. */
export interface ImageRef {
  assetId: string;
  a: number;
  w: number;
  h: number;
}

export interface TextPageData {
  lines: RawPage;
  images?: ImageRef[];
}

export interface ComicPageData {
  w: number;
  h: number;
  /** The stored image for this page. Metadata only; the bytes live in nx_assets. */
  assetId?: string;
}

export type BookKind = "text" | "comic";

export interface Bookmark {
  p: number;
  l: number;
  s: string;
}

export interface Position {
  p: number;
  l: number;
}

export interface Book {
  id: string;
  title: string;
  kind: BookKind;
  pageCount: number;
  bookmarks: Bookmark[];
  position: Position | null;
  lastOpenedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BookRow {
  id: string;
  title: string;
  kind: BookKind;
  page_count: number;
  bookmarks: Bookmark[] | null;
  position: Position | null;
  last_opened_at: string | null;
  created_at: string;
  updated_at: string;
}

export function toBook(row: BookRow): Book {
  return {
    id: row.id,
    title: row.title,
    kind: row.kind,
    pageCount: row.page_count,
    bookmarks: row.bookmarks ?? [],
    position: row.position ?? null,
    lastOpenedAt: row.last_opened_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
