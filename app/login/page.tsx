import Link from "next/link";
import { redirect } from "next/navigation";
import AuthForm from "@/components/AuthForm";
import { getCurrentUser, safeNext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: { next?: string };
}) {
  const next = safeNext(searchParams.next);
  const user = await getCurrentUser();
  if (user) redirect(next);

  return (
    <main className="wrap" style={{ maxWidth: 420, paddingTop: 40, paddingBottom: 40 }}>
      <Link href="/" className="brand" style={{ marginBottom: 24 }}>
        <span className="dot" aria-hidden="true" />
        Nightiex
      </Link>

      <h1 style={{ marginTop: 24 }}>Your private reading space</h1>
      <p className="muted" style={{ marginBottom: 22 }}>
        Sign in to see your saved books, comics and bookmarks.
      </p>

      <AuthForm next={next} />

      <p className="small muted" style={{ marginTop: 22 }}>
        <Link href="/">Back to the home page</Link>
      </p>
    </main>
  );
}
