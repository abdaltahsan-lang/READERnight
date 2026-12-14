"use client";
import { useEffect, useRef, useState } from "react";
import { api, cached, cache, defaults, msg } from "./client";
import Library from "./Library";
import Reader from "./Reader";
import Modal from "./Modal";

export default function App() {
  const [user, setUser] = useState(undefined);
  const [prefs, setPrefs] = useState(defaults);
  const [notice, setNotice] = useState("");
  const [route, setRoute] = useState("");
  const [mode, setMode] = useState("login");
  const [busy, setBusy] = useState(false);
  const [settings, showSettings] = useState(false);
  const [draft, setDraft] = useState(defaults);
  const [account, showAccount] = useState(false);
  const file = useRef(null);

  function apply(next) {
    const value = { ...defaults, ...next };
    value.dimmer = Math.max(0, Math.min(65, Number(value.dimmer) || 0));
    value.warm = Math.max(0, Math.min(55, Number(value.warm) || 0));
    setPrefs(value);
    document.documentElement.dataset.theme = value.theme;
    document.documentElement.style.setProperty("--reader-dimmer", String(value.dimmer / 100));
    document.documentElement.style.setProperty("--reader-warm", String(value.warm / 100));
  }

  async function boot() {
    try {
      const r = await api("session");
      if (r.user) {
        try {
          const cleanup = await api("clearStalledImports");
          if (cleanup.marked) setNotice(`Marked ${cleanup.marked} old, unprocessed import(s) as failed. Their stored originals are preserved; re-import the files through browser processing.`);
        } catch {}
      }
      setUser(r.user);
      apply(r.user?.prefs || { theme: cached("nr-theme") || "dark" });
    } catch (e) {
      setNotice(msg(e));
      setUser(null);
      apply({ theme: cached("nr-theme") || "dark" });
    }
  }

  useEffect(() => {
    boot();
    const onRoute = () => setRoute(location.hash.slice(1));
    onRoute();
    window.addEventListener("hashchange", onRoute);
    return () => window.removeEventListener("hashchange", onRoute);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 8000);
    return () => clearTimeout(t);
  }, [notice]);

  async function savePrefs(value) {
    try {
      if (user) await api("prefs", { value });
      apply(value);
      cache("nr-theme", value.theme);
      return true;
    } catch (e) {
      setNotice(msg(e));
      return false;
    }
  }

  async function submitAuth(e) {
    e.preventDefault();
    setBusy(true);
    const f = new FormData(e.currentTarget);
    try {
      const r = await api(mode, { login: f.get("login"), password: f.get("password"), prefs });
      setUser(r.user);
      apply(r.user.prefs);
    } catch (e) {
      setNotice(msg(e));
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    try {
      await api("logout");
      setUser(null);
      location.hash = "";
      showAccount(false);
    } catch (e) {
      setNotice(msg(e));
    }
  }

  const read = /^read\/([0-9a-f-]{36})(?:\/(\d+))?$/.exec(route);

  return (
    <div className={read ? "app reading" : "app"}>
      {read && <div className="readingOverlay" aria-hidden="true" />}
      {notice && <aside className="toast" role="alert">{notice}<button onClick={() => setNotice("")}>×</button></aside>}
      {!read && (
        <header className="topbar">
          <button className="brand" onClick={() => { location.hash = ""; }}>
            <span>N</span> Nightiex <em>Reader</em>
          </button>
          <nav>
            <button onClick={() => savePrefs({ ...prefs, theme: prefs.theme === "dark" ? "light" : "dark" })}>
              {prefs.theme === "dark" ? "Light" : "Dark"}
            </button>
            {user && <button onClick={() => showAccount(true)}>Account</button>}
          </nav>
        </header>
      )}

      {user === undefined ? (
        <main className="center"><h1>Opening your shelf</h1></main>
      ) : !user ? (
        <main className="signin">
          <section className="hero">
            <p className="eyebrow">A private reading room</p>
            <h1>Keep the words. Keep your place.</h1>
            <p>Import PDFs and comics, read them comfortably, bookmark exact positions, and search extracted document or comic text inside your own library.</p>
            <button onClick={() => file.current.click()}>Open a local PDF without saving</button>
            <input hidden ref={file} type="file" accept="application/pdf,.pdf" onChange={e => {
              const picked = e.target.files?.[0];
              if (picked) window.open(URL.createObjectURL(picked), "_blank", "noopener,noreferrer");
              e.target.value = "";
            }} />
          </section>
          <form className="panel auth" onSubmit={submitAuth}>
            <p className="eyebrow">{mode === "login" ? "Sign in" : "Create account"}</p>
            <h2>{mode === "login" ? "Welcome back" : "Start a private library"}</h2>
            <label>Username<input name="login" required minLength="3" maxLength="48" autoComplete="username" /></label>
            <label>Passphrase<input name="password" required minLength="12" maxLength="256" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} /></label>
            <button className="primary" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Register"}</button>
            <button type="button" onClick={() => setMode(mode === "login" ? "register" : "login")}>
              {mode === "login" ? "Need an account?" : "Already registered?"}
            </button>
          </form>
        </main>
      ) : read ? (
        <Reader id={read[1]} target={read[2] ? Number(read[2]) : null} user={user} prefs={prefs} notify={setNotice} openSettings={() => { setDraft(prefs); showSettings(true); }} />
      ) : (
        <Library notify={setNotice} openSettings={() => { setDraft(prefs); showSettings(true); }} />
      )}

      {settings && (
        <Modal title="Reading settings" close={() => showSettings(false)}>
          <label>Theme<select value={draft.theme} onChange={e => setDraft({ ...draft, theme: e.target.value })}><option>dark</option><option>light</option></select></label>
          <label>Typeface<select value={draft.font} onChange={e => setDraft({ ...draft, font: e.target.value })}><option>serif</option><option>sans-serif</option><option>monospace</option></select></label>
          <label>Text size {draft.size}<input type="range" min="14" max="32" value={draft.size} onChange={e => setDraft({ ...draft, size: Number(e.target.value) })} /></label>
          <label>Line height {draft.line}<input type="range" min="1.2" max="2.4" step="0.05" value={draft.line} onChange={e => setDraft({ ...draft, line: Number(e.target.value) })} /></label>
          <label>Measure {draft.width}<input type="range" min="40" max="96" value={draft.width} onChange={e => setDraft({ ...draft, width: Number(e.target.value) })} /></label>
          <label>Alignment<select value={draft.align} onChange={e => setDraft({ ...draft, align: e.target.value })}><option>left</option><option>justify</option></select></label>
          <label>Screen dimmer · {draft.dimmer}%<input type="range" min="0" max="65" step="1" value={draft.dimmer} onChange={e => setDraft({ ...draft, dimmer: Number(e.target.value) })} /></label>
          <label>Warm overlay · {draft.warm}%<input type="range" min="0" max="55" step="1" value={draft.warm} onChange={e => setDraft({ ...draft, warm: Number(e.target.value) })} /></label>
          <button type="button" onClick={() => setDraft({ ...draft, dimmer: 0, warm: 0 })}>Reset lighting</button>
          <p className="sample" style={{ fontFamily: draft.font, fontSize: draft.size, lineHeight: draft.line, textAlign: draft.align, maxWidth: draft.width + "ch" }}>A quiet reader leaves the page in charge. Controls appear when needed and get out of the way when you focus.</p>
          <button className="primary" onClick={async () => { if (await savePrefs(draft)) showSettings(false); }}>Save settings</button>
        </Modal>
      )}

      {account && (
        <Modal title={user.login} close={() => showAccount(false)}>
          <form onSubmit={async e => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            try {
              await api("password", { current: f.get("current"), next: f.get("next") });
              setNotice("Passphrase changed. Other sessions were signed out.");
              showAccount(false);
            } catch (x) { setNotice(msg(x)); }
          }}>
            <label>Current passphrase<input name="current" type="password" required minLength="12" /></label>
            <label>New passphrase<input name="next" type="password" required minLength="12" /></label>
            <button>Change passphrase</button>
          </form>
          <hr />
          <button className="danger" onClick={logout}>Sign out</button>
        </Modal>
      )}
    </div>
  );
}