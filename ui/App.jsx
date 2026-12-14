"use client";
import { useEffect, useRef, useState } from "react";
import { api, cached, cache, defaults, msg } from "./client";
import Library from "./Library";
import Reader from "./Reader";
import Modal from "./Modal";
import { FONT_GROUPS, fontCss, ensureGoogleFont, THEME_OPTIONS, THEME_PALETTES } from "./reading-settings";


function SettingRange({ label, value, min, max, step = 1, unit = "", onChange }) {
  const display = Number.isInteger(value) ? value : Number(value).toFixed(2).replace(/0+$/, "").replace(/\\.$/, "");
  return (
    <label className="setting-range">
      <span>{label}<output>{display}{unit}</output></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function SettingToggle({ checked, onChange, children }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}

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
    value.dimmer = Math.max(0, Math.min(80, Number(value.dimmer) || 0));
    value.warm = Math.max(0, Math.min(80, Number(value.warm) || 0));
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

  useEffect(() => {
    ensureGoogleFont(prefs.font);
    if (settings) ensureGoogleFont(draft.font);
  }, [prefs.font, draft.font, settings]);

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
            <button onClick={() => savePrefs({ ...prefs, theme: prefs.theme === "light" ? "dark" : "light" })}>
              {prefs.theme === "light" ? "Dark" : "Light"}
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
          <div className="reader-settings">
            <section className="settings-section">
              <h3>Theme and typeface</h3>
              <label>Theme
                <select value={draft.theme} onChange={(e) => setDraft({ ...draft, theme: e.target.value })}>
                  {THEME_OPTIONS.map((theme) => <option key={theme.value} value={theme.value}>{theme.label}</option>)}
                </select>
              </label>
              <label>Typeface
                <select value={draft.font} onChange={(e) => setDraft({ ...draft, font: e.target.value })}>
                  <option value="serif">System serif</option>
                  <option value="sans-serif">System sans</option>
                  <option value="monospace">System monospace</option>
                  {FONT_GROUPS.map(([group, names]) => (
                    <optgroup label={group} key={group}>
                      {names.map((name) => <option value={name} key={name}>{name}</option>)}
                    </optgroup>
                  ))}
                </select>
              </label>
            </section>

            <section className="settings-section">
              <h3>Typography</h3>
              <div className="setting-grid">
                <SettingRange label="Text size" value={draft.size} min={12} max={36} onChange={(size) => setDraft({ ...draft, size })} unit=" px" />
                <SettingRange label="Font weight" value={draft.weight} min={300} max={800} step={100} onChange={(weight) => setDraft({ ...draft, weight })} />
                <SettingRange label="Line height" value={draft.line} min={1.2} max={2.4} step={0.05} onChange={(line) => setDraft({ ...draft, line })} />
                <SettingRange label="Line width" value={draft.width} min={40} max={96} onChange={(width) => setDraft({ ...draft, width })} unit=" ch" />
                <SettingRange label="Letter spacing" value={draft.letterSpacing} min={-0.5} max={3} step={0.1} onChange={(letterSpacing) => setDraft({ ...draft, letterSpacing })} unit=" px" />
                <SettingRange label="Word spacing" value={draft.wordSpacing} min={0} max={10} step={0.5} onChange={(wordSpacing) => setDraft({ ...draft, wordSpacing })} unit=" px" />
                <SettingRange label="Side margin" value={draft.sideMargin} min={8} max={48} onChange={(sideMargin) => setDraft({ ...draft, sideMargin })} unit=" px" />
                <SettingRange label="Paragraph gap" value={draft.paragraphGap} min={0} max={2} step={0.1} onChange={(paragraphGap) => setDraft({ ...draft, paragraphGap })} unit=" em" />
              </div>
              <label>Alignment
                <select value={draft.align} onChange={(e) => setDraft({ ...draft, align: e.target.value })}>
                  <option value="left">Left</option><option value="justify">Justified</option>
                </select>
              </label>
              <div className="settings-toggles">
                <SettingToggle checked={draft.weight >= 600} onChange={(checked) => setDraft({ ...draft, weight: checked ? 700 : 400 })}>Bold</SettingToggle>
                <SettingToggle checked={draft.italic} onChange={(italic) => setDraft({ ...draft, italic })}>Italic</SettingToggle>
                <SettingToggle checked={draft.underline} onChange={(underline) => setDraft({ ...draft, underline })}>Underline</SettingToggle>
                <SettingToggle checked={draft.smallCaps} onChange={(smallCaps) => setDraft({ ...draft, smallCaps })}>Small caps</SettingToggle>
                <SettingToggle checked={draft.uppercase} onChange={(uppercase) => setDraft({ ...draft, uppercase })}>Uppercase</SettingToggle>
                <SettingToggle checked={draft.indent} onChange={(indent) => setDraft({ ...draft, indent })}>Book-style paragraph indent</SettingToggle>
              </div>
            </section>

            <section className="settings-section">
              <h3>Screen lighting</h3>
              <div className="setting-grid">
                <SettingRange label="Dimmer" value={draft.dimmer} min={0} max={80} step={5} onChange={(dimmer) => setDraft({ ...draft, dimmer })} unit="%" />
                <SettingRange label="Warm overlay" value={draft.warm} min={0} max={80} step={5} onChange={(warm) => setDraft({ ...draft, warm })} unit="%" />
              </div>
            </section>

            <section className="settings-section">
              <h3>Live preview</h3>
              <div className="sample" style={{
                background: THEME_PALETTES[draft.theme]?.panel || THEME_PALETTES.dark.panel,
                color: THEME_PALETTES[draft.theme]?.text || THEME_PALETTES.dark.text,
                borderColor: THEME_PALETTES[draft.theme]?.line || THEME_PALETTES.dark.line,
                fontFamily: fontCss(draft.font),
                fontSize: draft.size,
                fontWeight: draft.weight,
                fontStyle: draft.italic ? "italic" : "normal",
                fontVariant: draft.smallCaps ? "small-caps" : "normal",
                textTransform: draft.uppercase ? "uppercase" : "none",
                textDecoration: draft.underline ? "underline" : "none",
                lineHeight: draft.line,
                letterSpacing: draft.letterSpacing + "px",
                wordSpacing: draft.wordSpacing + "px",
                textAlign: draft.align,
                maxWidth: draft.width + "ch",
                padding: draft.sideMargin + "px",
                margin: "12px auto",
              }}>
                <p style={{ margin: 0, textIndent: draft.indent ? "1.2em" : 0 }}>A quiet reader leaves the page in charge. আপনার পড়ার অভিজ্ঞতা নিজের মতো সাজিয়ে নিন.</p>
              </div>
            </section>

            <div className="settings-actions">
              <button type="button" onClick={() => setDraft(defaults)}>Reset defaults</button>
              <button className="primary" onClick={async () => { if (await savePrefs(draft)) showSettings(false); }}>Save settings</button>
            </div>
          </div>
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