import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function LandingPage() {
  const user = await getCurrentUser();

  return (
    <main className="wrap">
      <div className="landing-head">
        <span className="brand">
          <span className="dot" aria-hidden="true" />
          Nightiex
        </span>
        <Link className="btn" href={user ? "/home" : "/login"}>
          {user ? "Open app" : "Sign in"}
        </Link>
      </div>

      <section className="hero">
        <h1>Read in the dark. Keep the words, not the file.</h1>
        <p className="muted" style={{ maxWidth: 520 }}>
          Nightiex turns a PDF into clean, reflowed text or a dark comic. Your library keeps the
          scanned text and the page images. The PDF itself is never uploaded or stored.
        </p>
        <div className="row" style={{ marginTop: 18, flexWrap: "wrap" }}>
          <Link className="btn primary" href={user ? "/home" : "/login"}>
            {user ? "Open your library" : "Open the app"}
          </Link>
          <Link className="btn ghost" href="/login">
            {user ? "Account" : "Create an account"}
          </Link>
        </div>
      </section>

      <section className="stack" style={{ marginTop: 28 }}>
        <h2>What you can do</h2>
        <div className="feature">
          <div>
            <b>Scan to text</b>
            <p>Line data is stored, so font, size, spacing and reflow stay adjustable forever.</p>
          </div>
        </div>
        <div className="feature">
          <div>
            <b>Scan to comic</b>
            <p>Pages become small WebP images. Speech bubbles and panel gaps go dark on your device.</p>
          </div>
        </div>
        <div className="feature">
          <div>
            <b>Read anywhere</b>
            <p>Scroll or swipe. Position and bookmarks are saved to your account.</p>
          </div>
        </div>
      </section>
    </main>
  );
}
