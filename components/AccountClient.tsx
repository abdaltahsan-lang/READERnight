"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export default function AccountClient({
  username,
  storageBytes,
  limitBytes,
  books,
  comics,
}: {
  username: string;
  storageBytes: number;
  limitBytes: number;
  books: number;
  comics: number;
}) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function signOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // The cookie is cleared on the next successful call.
    }
    router.replace("/");
    router.refresh();
  }

  async function deleteAccount() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, confirm }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Could not delete the account.");
        setBusy(false);
        return;
      }
      router.replace("/");
      router.refresh();
    } catch {
      setError("No connection. Try again.");
      setBusy(false);
    }
  }

  const usedPct = Math.min(100, Math.round((storageBytes / limitBytes) * 100));

  return (
    <>
      <section className="card" style={{ cursor: "default" }}>
        <div className="meta" style={{ marginBottom: 6 }}>
          <span className="badge">Signed in</span>
        </div>
        <h3>{username}</h3>
        <p className="small muted" style={{ marginBottom: 0 }}>
          {books} {books === 1 ? "book" : "books"} · {comics} {comics === 1 ? "comic" : "comics"}
        </p>
      </section>

      <section className="card" style={{ cursor: "default" }}>
        <h3>Shared site storage</h3>
        <p className="small muted">
          {size(storageBytes)} of {size(limitBytes)} used across all Nightiex accounts.
        </p>
        <div className="progress">
          <i style={{ width: `${usedPct}%` }} />
        </div>
        <p className="small muted" style={{ marginTop: 10, marginBottom: 0 }}>
          The shared 1 GB allowance includes every account and leaves a small safety margin below
          Neon&apos;s project limit. PDF files are never stored.
        </p>
      </section>

      <button className="btn block" onClick={signOut} disabled={signingOut}>
        {signingOut ? "Signing out…" : "Sign out"}
      </button>

      <section style={{ marginTop: 28 }}>
        <h2>Delete account</h2>
        <p className="small muted">
          This removes your account, every saved book, comic, bookmark and image. Your old PDFs in
          other tables are not touched. This cannot be undone.
        </p>
        <label className="field">
          <span>Password</span>
          <input
            className="input"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <label className="field">
          <span>Type DELETE to confirm</span>
          <input
            className="input"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoCapitalize="characters"
          />
        </label>
        {error ? (
          <p className="note error small" role="alert">
            {error}
          </p>
        ) : null}
        <button
          className="btn danger block"
          onClick={deleteAccount}
          disabled={busy || confirm !== "DELETE" || !password}
        >
          {busy ? "Deleting…" : "Delete my account and data"}
        </button>
      </section>
    </>
  );
}
