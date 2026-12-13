"use client";
import { useCallback, useEffect, useState } from "react";
import { api, art, bytes, msg } from "./client";
import Import from "./Import";
import Modal from "./Modal";

function status(book) {
  if (book.state !== "ready") return book.state;
  if (book.finished) return "Completed";
  if (book.opened) return "Reading";
  return "Unread";
}

function progress(book) {
  if (book.finished) return 100;
  if (!book.opened || !book.total) return 0;
  return Math.min(99, Math.floor(((book.pos?.n || 1) - 1) * 100 / book.total));
}

export default function Library({ notify, openSettings }) {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState("Library");
  const [filter, setFilter] = useState("All");
  const [sort, setSort] = useState("Recent");
  const [shelf, setShelf] = useState("");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState(null);
  const [searching, setSearching] = useState(false);
  const [manage, setManage] = useState(null);
  const [name, setName] = useState("");
  const [editShelf, setEditShelf] = useState("");

  const refresh = useCallback(async () => {
    try { setData(await api("library")); } catch (e) { notify(msg(e)); }
  }, [notify]);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    if (!data?.books?.some(b => !["ready", "failed"].includes(b.state))) return;
    const t = setInterval(refresh, 3000);
    return () => clearInterval(t);
  }, [data, refresh]);

  async function mutate(op, payload) {
    try { await api(op, payload); await refresh(); return true; } catch (e) { notify(msg(e)); return false; }
  }

  async function search(e) {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    try { setHits((await api("search", { q: query.trim() })).hits); } catch (e) { notify(msg(e)); } finally { setSearching(false); }
  }

  const books = (data?.books || []).filter(b => {
    const inShelf = !shelf || data.members.some(m => m.book === b.id && m.shelf === shelf);
    const inFilter = filter === "All" || status(b) === filter;
    const inQuery = [b.title, b.author, b.fmt].join(" ").toLowerCase().includes(query.toLowerCase());
    return inShelf && inFilter && inQuery;
  });

  if (sort === "Title") books.sort((a, b) => a.title.localeCompare(b.title));
  if (sort === "Progress") books.sort((a, b) => progress(b) - progress(a) || a.title.localeCompare(b.title));

  const item = data?.books.find(b => b.id === manage);
  const open = (id, n) => { location.hash = `read/${id}${n ? "/" + n : ""}`; };

  return (
    <main className="library">
      <aside className="rail">
        <p className="eyebrow">Reading room</p>
        {["Library", "Import", "Collections"].map(x => <button key={x} className={tab === x ? "active" : ""} onClick={() => setTab(x)}>{x}</button>)}
        <hr />
        <button onClick={openSettings}>Reading settings</button>
        {data && <small>{bytes(data.usage.images)} images<br />{bytes(data.usage.pages + data.usage.marks)} records</small>}
      </aside>

      <section className="workspace">
        {tab === "Import" ? (
          <>
            <Import refresh={refresh} notify={notify} />
            <h2>Processing queue</h2>
            {(data?.books || []).slice(0, 12).map(b => (
              <div className="row" key={b.id}><strong>{b.title}</strong><small>{b.message || `${b.state} · ${b.done}/${b.total || "?"}`}</small>{b.state === "ready" && <button onClick={() => open(b.id)}>Read</button>}</div>
            ))}
          </>
        ) : tab === "Collections" ? (
          <>
            <p className="eyebrow">Collections</p>
            <h1>Organise your shelf</h1>
            <form className="tools" onSubmit={async e => {
              e.preventDefault();
              if (await mutate("collection", editShelf ? { id: editShelf, name } : { name })) { setName(""); setEditShelf(""); }
            }}>
              <label>Name<input value={name} required maxLength="80" onChange={e => setName(e.target.value)} /></label>
              <button className="primary">{editShelf ? "Save" : "Create"}</button>
              {editShelf && <button type="button" onClick={() => { setName(""); setEditShelf(""); }}>Cancel</button>}
            </form>
            {data?.shelves.map(s => (
              <div className="row" key={s.id}>
                <button onClick={() => { setShelf(s.id); setTab("Library"); }}>{s.name}</button>
                <small>{data.members.filter(m => m.shelf === s.id).length} items</small>
                <button onClick={() => { setEditShelf(s.id); setName(s.name); }}>Rename</button>
                <button className="danger" onClick={async () => { if (confirm("Delete this collection? Books stay in your library.")) await mutate("collection", { id: s.id, remove: true }); }}>Delete</button>
              </div>
            ))}
          </>
        ) : (
          <>
            <div className="between">
              <div><p className="eyebrow">Library</p><h1>Your shelf</h1></div>
              <button className="primary" onClick={() => setTab("Import")}>Import</button>
            </div>
            <form className="search" onSubmit={search}>
              <input value={query} onChange={e => { setQuery(e.target.value); setHits(null); }} placeholder="Search title, author, or inside extracted text" />
              <button disabled={searching || !query.trim()}>{searching ? "Searching…" : "Search inside"}</button>
            </form>
            <div className="tools filters">
              <label>Status<select value={filter} onChange={e => setFilter(e.target.value)}>{["All", "Reading", "Completed", "Unread"].map(x => <option key={x}>{x}</option>)}</select></label>
              <label>Collection<select value={shelf} onChange={e => setShelf(e.target.value)}><option value="">All collections</option>{data?.shelves.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
              <label>Sort<select value={sort} onChange={e => setSort(e.target.value)}>{["Recent", "Title", "Progress"].map(x => <option key={x}>{x}</option>)}</select></label>
            </div>

            {hits && <section className="results"><h2>Passages</h2>{hits.length ? hits.map(h => <button key={h.book + h.n} onClick={() => open(h.book, h.n)}><strong>{h.title} · p. {h.n}</strong><span>{h.snippet || "Match on this page"}</span></button>) : <p>No matching pages.</p>}</section>}

            {!data ? <p>Loading…</p> : books.length === 0 ? (
              <div className="empty"><h2>{data.books.length ? "No matching items" : "Your shelf is empty"}</h2><p>Import a PDF or comic to start.</p></div>
            ) : (
              <div className="grid">
                {books.map(b => (
                  <article className="book" key={b.id}>
                    <button className="cover" disabled={b.state !== "ready"} onClick={() => open(b.id)} aria-label={`Open ${b.title}`}>
                      {b.cover && b.state === "ready" ? <img alt="" loading="lazy" src={art(b.id, b.cover)} /> : <span>{b.fmt.toUpperCase()}</span>}
                    </button>
                    <p className="eyebrow">{b.fmt.toUpperCase()} · {status(b)}</p>
                    <h3>{b.title}</h3>
                    {b.author && <small>{b.author}</small>}
                    {b.state === "ready" ? <><progress max="100" value={progress(b)} /><small>{b.total} pages · {progress(b)}%</small></> : <small>{b.message || `${b.state} · ${b.done}/${b.total || "?"}`}</small>}
                    <div className="tools">{b.state === "ready" && <button onClick={() => open(b.id)}>{b.opened ? "Resume" : "Read"}</button>}<button onClick={() => setManage(b.id)}>Manage</button></div>
                  </article>
                ))}
              </div>
            )}
          </>
        )}
      </section>

      {item && (
        <Modal title={item.title} close={() => setManage(null)}>
          <h3>Collections</h3>
          {data.shelves.length ? data.shelves.map(s => (
            <label className="check" key={s.id}><input type="checkbox" checked={data.members.some(m => m.book === item.id && m.shelf === s.id)} onChange={e => mutate("member", { id: item.id, shelf: s.id, add: e.target.checked })} />{s.name}</label>
          )) : <p>No collections yet.</p>}
          {item.state === "ready" && <button onClick={() => mutate("finish", { id: item.id, value: !item.finished })}>{item.finished ? "Mark not completed" : "Mark completed"}</button>}
          <hr />
          <button className="danger" onClick={async () => { if (confirm("Delete this item, bookmarks, extracted text and images?") && await mutate("delete", { id: item.id })) setManage(null); }}>Delete book and files</button>
        </Modal>
      )}
    </main>
  );
}