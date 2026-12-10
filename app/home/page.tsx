import Link from "next/link";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await requireUser("/home");

  return (
    <main className="wrap page">
      <div className="appbar" style={{ margin: "0 -16px 16px", paddingInline: 16 }}>
        <span className="brand">
          <span className="dot" aria-hidden="true" />
          Nightiex
        </span>
        <span className="spacer" />
        <Link className="btn" href="/account" aria-label="Account">
          {user.username}
        </Link>
      </div>
      <h1>Your library</h1>
      <p className="muted">The scanner and library arrive in the next phase.</p>
    </main>
  );
}
