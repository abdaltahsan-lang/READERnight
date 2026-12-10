import Link from "next/link";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const user = await requireUser("/account");

  return (
    <main className="wrap page">
      <h1>Account</h1>
      <p className="muted">Signed in as {user.username}.</p>
      <Link className="btn" href="/home">
        Back to library
      </Link>
    </main>
  );
}
