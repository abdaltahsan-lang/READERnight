import Link from "next/link";
import DemoBox from "@/components/DemoBox";
import { getCurrentUser } from "@/lib/auth";
import { DEFAULT_SETTINGS } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default async function LandingPage() {
  const user = await getCurrentUser();

  return (
    <>
      <header className="wrap">
        <div className="landing-head">
          <span className="brand">
            <span className="dot" aria-hidden="true" />
            Nightiex
          </span>
          <nav className="row" style={{ gap: 8 }}>
            {user ? (
              <Link className="btn primary" href="/home">
                Open app
              </Link>
            ) : (
              <>
                <Link className="btn ghost" href="/login">
                  Sign in
                </Link>
                <Link className="btn primary" href="/login">
                  Open app
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="wrap" style={{ paddingBottom: 48 }}>
        <div className="landing-grid">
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
              <Link className="btn ghost" href={user ? "/account" : "/login"}>
                {user ? "Account" : "Create an account"}
              </Link>
            </div>
            <p className="small muted" style={{ marginTop: 14 }}>
              Works with text-based PDFs. Scanned pages that are only images have no text to
              extract, so scan them as a comic instead.
            </p>
          </section>

          <section aria-labelledby="preview-title">
            <h2 id="preview-title" style={{ fontSize: 15, color: "var(--muted)", fontWeight: 500 }}>
              Preview the reading settings
            </h2>
            <DemoBox settings={DEFAULT_SETTINGS} />
          </section>
        </div>

        <section className="stack" style={{ marginTop: 32 }}>
          <h2>What you can do</h2>
          <div className="feature">
            <div>
              <b>Scan to text</b>
              <p>
                Extracted lines are saved, so font, size, spacing, margins and reflow stay
                adjustable. Bold, italic, headings, tables and figures are kept.
              </p>
            </div>
          </div>
          <div className="feature">
            <div>
              <b>Scan to comic</b>
              <p>
                Pages become small WebP images. Speech bubbles and panel gaps go dark on your
                device, and the settings stay adjustable.
              </p>
            </div>
          </div>
          <div className="feature">
            <div>
              <b>Read anywhere</b>
              <p>
                Scroll or swipe through books and comics. Your position and bookmarks are saved to
                your account.
              </p>
            </div>
          </div>
        </section>

        <section style={{ marginTop: 32 }}>
          <div className="empty">
            <b>Ready when you are</b>
            <span className="small">Scan a PDF, or open one just to read it. Nothing is stored unless you scan it.</span>
            <Link className="btn primary" href={user ? "/home" : "/login"}>
              {user ? "Go to your library" : "Start with an account"}
            </Link>
          </div>
        </section>
      </main>
    </>
  );
}
