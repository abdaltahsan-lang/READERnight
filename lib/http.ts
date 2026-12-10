import { NextResponse } from "next/server";

export function json<T>(data: T, init?: ResponseInit) {
  return NextResponse.json(data, init);
}

export function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

/** Reads a JSON body with a size guard. */
export async function readJson<T = unknown>(req: Request, maxBytes = 512 * 1024): Promise<T> {
  const text = await req.text();
  if (text.length > maxBytes) throw new Error("Request body is too large.");
  return JSON.parse(text) as T;
}

export function messageOf(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}
