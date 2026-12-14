import Link from "next/link";
import AccountClient from "@/components/AccountClient";
import BottomNav from "@/components/BottomNav";
import { requireUser } from "@/lib/auth";
import { databaseStoredBytes } from "@/lib/books";
import { db } from "@/lib/db";
import { LIMITS } from "@/lib/limits";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const user = await requireUser("/account");

  let books = 0;
  let comics = 0;
  let storageBytes = 0;
  let warning = "";

  try {
    const sql = db();
    const rows = (await sql`
      SELECT kind, count(*)::int AS total
      FROM nx_books
      WHERE user_id = ${user.id}
      GROUP BY kind
    `) as Array<{ kind: string; total: number }>;
    for (const row of rows) {
      if (row.kind === "comic") comics = row.total;
      else books = row.total;
    }
    storageBytes = await databaseStoredBytes();
  } catch {
    warning = "Some account details could not load.";
  }

  return (
    <>
      <div className="appbar">
        <Link className="brand" href="/home">
          <span className="dot" aria-hidden="true" />
          Nightiex
        </Link>
        <span className="spacer" />
        <Link className="btn" href="/home">
          Library
        </Link>
      </div>
      <main className="wrap page">
        <h1>Account</h1>
        <p className="small muted">Profile and account settings. Your library stays on the home screen.</p>
        {warning ? (
          <p className="note error small" role="alert">
            {warning}
          </p>
        ) : null}
        <AccountClient
          username={user.username}
          storageBytes={storageBytes}
          limitBytes={LIMITS.siteStorageLimitBytes}
          books={books}
          comics={comics}
        />
      </main>
      <BottomNav active="account" />
    </>
  );
}
