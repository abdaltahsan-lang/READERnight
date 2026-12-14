import { randomUUID } from "node:crypto";
import { db, bad, trim, asUUID, asPass, hashPass, passMatches, rate, currentUser, createSession, sessionToken, digest, uploadForm, uploadedSize, verifyPageAsset, deleteBookStorage, publicBook } from "./server";
import { cleanPosition, initialPosition } from "./position.mjs";

const formats = ["pdf", "cbz", "png", "jpg", "jpeg", "webp"];
const treatments = ["auto", "text", "comic"];
const languages = ["eng", "ben", "jpn", "eng+ben", "eng+jpn"];

function pick(v, choices, label = "Option") {
  if (!choices.includes(v)) bad(`${label} is unsupported.`);
  return v;
}

function pref(v = {}) {
  const num = (x, min, max, fallback) => Number.isFinite(Number(x)) && Number(x) >= min && Number(x) <= max ? Number(x) : fallback;
  const yesNo = (x, fallback = false) => typeof x === "boolean" ? x : fallback;
  const themes = ["dark", "light", "black", "charcoal", "navy", "warm"];
  const fonts = [
    "serif", "sans-serif", "monospace",
    "Merriweather", "Lora", "Source Serif 4", "Literata", "Crimson Pro", "EB Garamond", "Libre Baskerville", "PT Serif", "Noto Serif", "Bitter", "Spectral", "Cormorant Garamond", "Playfair Display", "Vollkorn",
    "Inter", "Open Sans", "Roboto", "Lato", "Nunito", "Poppins", "Lexend", "Atkinson Hyperlegible", "Work Sans", "DM Sans", "Montserrat", "Noto Sans", "Source Sans 3", "IBM Plex Sans", "Rubik", "Mulish",
    "Roboto Mono", "Courier Prime", "JetBrains Mono", "Source Code Pro", "IBM Plex Mono",
    "Noto Sans Bengali", "Noto Serif Bengali", "Hind Siliguri", "Anek Bangla", "Tiro Bangla", "Baloo Da 2", "Mina"
  ];
  return {
    theme: themes.includes(v.theme) ? v.theme : "dark",
    font: fonts.includes(v.font) ? v.font : "serif",
    size: num(v.size, 12, 36, 20),
    line: num(v.line, 1.2, 2.4, 1.65),
    width: num(v.width, 40, 96, 70),
    align: v.align === "justify" ? "justify" : "left",
    dimmer: num(v.dimmer, 0, 80, 0),
    warm: num(v.warm, 0, 80, 0),
    weight: num(v.weight, 300, 800, 400),
    letterSpacing: num(v.letterSpacing, -0.5, 3, 0),
    wordSpacing: num(v.wordSpacing, 0, 10, 0),
    sideMargin: num(v.sideMargin, 8, 48, 20),
    paragraphGap: num(v.paragraphGap, 0, 2, 0.7),
    italic: yesNo(v.italic),
    underline: yesNo(v.underline),
    smallCaps: yesNo(v.smallCaps),
    uppercase: yesNo(v.uppercase),
    indent: yesNo(v.indent, true)
  };
}

async function owned(tx, owner, id, lock = false) {
  id = asUUID(id);
  const rows = lock
    ? await tx`select * from nr_books where id = ${id} and owner = ${owner} for update`
    : await tx`select * from nr_books where id = ${id} and owner = ${owner}`;
  if (!rows.length) bad("Book not found.", 404);
  return rows[0];
}

async function savePosition(tx, book, payload) {
  const pos = cleanPosition(payload.pos, book.total);
  if (!pos || !Number.isSafeInteger(payload.seq) || payload.seq < 1) bad("Invalid reading position.");
  const writer = asUUID(payload.writer, "Reader session");
  const rows = await tx`
    update nr_books set pos = ${tx.json(pos)}, seq = ${payload.seq}, opened = now()
    where id = ${book.id} and writer = ${writer} and seq < ${payload.seq}
    returning id`;
  return { applied: rows.length > 0 };
}

export async function runAction(req, body, setCookie) {
  const sql = db();
  const op = body.op;

  if (op === "session") return { user: await currentUser(req) };

  if (op === "register" || op === "login") {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0] || req.headers.get("x-real-ip") || "local";
    const login = trim(body.login, 48, "Username").toLowerCase();
    if (!/^[a-z0-9][a-z0-9_.-]{2,47}$/.test(login)) bad("Use 3-48 letters, digits, dots, dashes or underscores.");
    const pass = asPass(body.password);
    await rate(`auth-ip:${ip}`, 80, 900);
    await rate(`auth-login:${login}`, 20, 900);

    let user;
    if (op === "register") {
      const rows = await sql`
        insert into nr_users(login, pass, prefs) values(${login}, ${await hashPass(pass)}, ${sql.json(pref(body.prefs))})
        on conflict do nothing
        returning id, login, prefs`;
      if (!rows.length) bad("Username unavailable.", 409);
      user = rows[0];
    } else {
      const [row] = await sql`select * from nr_users where login = ${login}`;
      if (!row || !(await passMatches(pass, row.pass))) bad("Username or passphrase is incorrect.", 401);
      user = { id: row.id, login: row.login, prefs: row.prefs };
    }
    setCookie(await createSession(sql, user.id));
    return { user };
  }

  const user = await currentUser(req);
  if (!user) bad("Please sign in.", 401);

  if (op === "logout") {
    await sql`delete from nr_sessions where token = ${digest(sessionToken(req))}`;
    setCookie("");
    return {};
  }

  if (op === "password") {
    await rate(`password:${user.id}`, 8, 900);
    const current = asPass(body.current);
    const next = asPass(body.next);
    await sql.begin(async tx => {
      const [row] = await tx`select pass from nr_users where id = ${user.id} for update`;
      if (!(await passMatches(current, row.pass))) bad("Current passphrase is incorrect.", 403);
      await tx`update nr_users set pass = ${await hashPass(next)} where id = ${user.id}`;
      await tx`delete from nr_sessions where owner = ${user.id}`;
      setCookie(await createSession(tx, user.id));
    });
    return {};
  }

  if (op === "prefs") {
    const value = pref(body.value);
    await sql`update nr_users set prefs = ${sql.json(value)} where id = ${user.id}`;
    return value;
  }

  if (op === "library") {
    const books = await sql`
      select id, title, author, fmt, treatment, lang, state, message, total, done, cover, toc, pos, opened, finished, created
      from nr_books where owner = ${user.id}
      order by coalesce(opened, created) desc`;
    const shelves = await sql`select id, name from nr_shelves where owner = ${user.id} order by lower(name)`;
    const members = await sql`select m.book, m.shelf from nr_members m join nr_books b on b.id = m.book where b.owner = ${user.id}`;
    const [usage] = await sql`
      select
        (select coalesce(sum(a.bytes),0) from nr_assets a join nr_books b on b.id=a.book where b.owner=${user.id}) as images,
        (select coalesce(sum(pg_column_size(p)),0) from nr_pages p join nr_books b on b.id=p.book where b.owner=${user.id}) as pages,
        (select coalesce(sum(pg_column_size(m)),0) from nr_marks m join nr_books b on b.id=m.book where b.owner=${user.id}) as marks`;
    return { books, shelves, members, usage };
  }

  if (op === "clearStalledImports") {
    const stale = await sql`
      update nr_books b
      set state='failed',
          message='Older import was waiting for the offline processor. The stored original is preserved; re-import the PDF with browser processing.',
          gc=false
      where b.owner = ${user.id}
        and b.state in ('upload','queued','processing')
        and b.input_bytes > 0
        and b.created < now() - interval '10 minutes'
        and not exists (select 1 from nr_pages p where p.book = b.id)
      returning b.id
    `;
    return { marked: stale.length };
  }

  if (op === "collection") {
    if (body.id) {
      const id = asUUID(body.id, "Collection");
      if (body.remove) {
        const rows = await sql`delete from nr_shelves where id = ${id} and owner = ${user.id} returning id`;
        if (!rows.length) bad("Collection not found.", 404);
        return {};
      }
      const name = trim(body.name, 80, "Collection name");
      const rows = await sql`update nr_shelves set name = ${name} where id = ${id} and owner = ${user.id} returning id`;
      if (!rows.length) bad("Collection not found.", 404);
      return {};
    }
    const name = trim(body.name, 80, "Collection name");
    const [row] = await sql`insert into nr_shelves(owner, name) values(${user.id}, ${name}) returning id, name`;
    return row;
  }

  if (op === "new") {
    await rate(`import:${user.id}`, 50, 3600);
    const fmt = pick(String(body.fmt || "").toLowerCase(), formats, "Format");
    const treatment = pick(body.treatment || "auto", treatments, "Interpretation");
    const lang = pick(body.lang || "eng", languages, "OCR language");
    const size = Number(body.size);
    if (!Number.isInteger(size) || size < 1 || size > 96 * 1024 * 1024) bad("Files must be 1 byte to 96 MiB.");
    const title = trim(body.title || "Untitled", 240, "Title");
    const id = await sql.begin(async tx => {
      const [count] = await tx`
        select count(*)::int as all, count(*) filter(where state in ('upload','queued','processing'))::int as pending
        from nr_books where owner = ${user.id}`;
      if (count.all >= 200) bad("Library limit reached: 200 items.", 409);
      if (count.pending >= 12) bad("Wait for current imports to finish.", 409);
      const [book] = await tx`
        insert into nr_books(owner, title, fmt, treatment, input_bytes, lang)
        values(${user.id}, ${title}, ${fmt}, ${treatment}, ${size}, ${lang})
        returning id`;
      return book.id;
    });
    return { id, form: await uploadForm(id, size) };
  }

  // Browser-side imports replace the old external worker queue.
  if (op === "beginImport") {
    await rate(`import:${user.id}`, 50, 3600);
    const fmt = pick(String(body.fmt || "").toLowerCase(), formats, "Format");
    const treatment = pick(body.treatment || "auto", treatments, "Interpretation");
    const lang = pick(body.lang || "eng", languages, "OCR language");
    const total = Number(body.total);
    if (!Number.isInteger(total) || total < 1 || total > 1000) bad("Supported range: 1-1000 pages.");
    const title = trim(body.title || "Untitled", 240, "Title");
    const [count] = await sql`
      select count(*)::int as all,
        count(*) filter(where state in ('upload','queued','processing'))::int as pending
      from nr_books where owner = ${user.id}`;
    if (count.all >= 200) bad("Library limit reached: 200 items.", 409);
    if (count.pending >= 12) bad("Finish or remove the current import before starting another.", 409);
    const [book] = await sql`
      insert into nr_books(owner,title,fmt,treatment,lang,total,state,input_bytes,accept_source_title)
      values(${user.id},${title},${fmt},${treatment},${lang},${total},'processing',0,false)
      returning id`;
    return { id: book.id, total };
  }

  if (op === "savePage") {
    const book = await owned(sql, user.id, body.id, true);
    if (book.state !== "processing") bad("This import is no longer active.", 409);
    const n = Number(body.n);
    const w = Number(body.w);
    const h = Number(body.h);
    const bytes = Number(body.bytes);
    const name = trim(body.art, 72, "Page asset name");
    if (!Number.isInteger(n) || n < 1 || n > book.total) bad("Page outside this book.");
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > 12000 || h > 12000) bad("Invalid page dimensions.");
    if (!Number.isInteger(bytes) || bytes < 1 || bytes > 1024 * 1024) bad("Page image exceeds the 1 MiB limit.");
    if (!/^[a-f0-9]{64}\.(webp|jpg|png)$/i.test(name)) bad("Invalid page asset name.");
    if (!(await verifyPageAsset(book.id, name, bytes))) bad("Uploaded page image is missing or incomplete.", 409);
    const bodyText = typeof body.body === "string" ? body.body.replace(/\0/g,"").slice(0,12000) : "";
    const blocks = Array.isArray(body.blocks)
      ? body.blocks.slice(0,40).map(x => ({t:String(x?.t || "").replace(/\0/g,"").slice(0,250),role:x?.role === "h" ? "h" : "p"})).filter(x => x.t)
      : [];
    const panels = Array.isArray(body.panels) ? body.panels.slice(0,48) : [];
    const words = Array.isArray(body.words) ? body.words.slice(0,50) : [];
    const kind = pick(body.kind || "ocr", ["embedded","ocr"], "Page text type");
    const warning = typeof body.warning === "string" ? body.warning.slice(0,500) : "";
    await sql.begin(async tx => {
      await tx`
        insert into nr_assets(book,name,bytes)
        values(${book.id},${name},${bytes})
        on conflict(book,name) do update set bytes=excluded.bytes`;
      await tx`
        insert into nr_pages(book,n,w,h,art,kind,body,blocks,panels,words,warning)
        values(${book.id},${n},${w},${h},${name},${kind},${bodyText},${tx.json(blocks)},${tx.json(panels)},${tx.json(words)},${warning})
        on conflict(book,n) do update set
          w=excluded.w,h=excluded.h,art=excluded.art,kind=excluded.kind,body=excluded.body,
          blocks=excluded.blocks,panels=excluded.panels,words=excluded.words,warning=excluded.warning`;
      await tx`
        update nr_books set
          done=(select count(*)::int from nr_pages where book=${book.id}),
          cover=case when ${n}=1 then ${name} else cover end
        where id=${book.id}`;
    });
    return { saved: true, n };
  }

  if (op === "finishImport") {
    const book = await owned(sql, user.id, body.id, true);
    const [counts] = await sql`select count(*)::int as saved from nr_pages where book=${book.id}`;
    const saved = Number(counts.saved || 0);
    if (!saved) {
      await sql`update nr_books set state='failed',done=0,message=${String(body.error || "No pages were saved.").slice(0,220)} where id=${book.id}`;
      return { saved: 0, total: book.total, failed: true };
    }
    const partial = saved < book.total;
    const message = partial
      ? `Partial: saved ${saved} of ${book.total} pages. Re-import the file to add missing pages.`
      : "";
    await sql`
      update nr_books set state='ready',done=${saved},message=${message},gc=false
      where id=${book.id}`;
    return { saved, total: book.total, partial };
  }

  if (op === "delete") {
    const book = await owned(sql, user.id, body.id);
    await deleteBookStorage(book.id);
    await sql`delete from nr_books where id=${book.id} and owner=${user.id}`;
    return {};
  }

  if (op === "updatePageText") {
    const book = await owned(sql, user.id, body.id);
    if (book.state !== "ready") bad("This book is not ready.", 409);
    const n = Number(body.n);
    if (!Number.isInteger(n) || n < 1 || n > book.total) bad("Page outside this book.");
    const bodyText = typeof body.body === "string" ? body.body.replace(/\0/g,"").slice(0,18000) : "";
    const blocks = Array.isArray(body.blocks)
      ? body.blocks.slice(0,60).map(x => ({t:String(x?.t || "").replace(/\0/g,"").slice(0,300),role:"p"})).filter(x => x.t)
      : [];
    const words = Array.isArray(body.words) ? body.words.slice(0,100) : [];
    const rows = await sql`
      update nr_pages set kind='ocr',body=${bodyText},blocks=${sql.json(blocks)},words=${sql.json(words)},warning=''
      where book=${book.id} and n=${n}
      returning n`;
    if (!rows.length) bad("Page not found.", 404);
    return { saved: true, n };
  }

  if (op === "search") {
    await rate(`search:${user.id}`, 120, 60);
    const q = trim(body.q, 160, "Search");
    const book = body.id ? asUUID(body.id) : null;
    const hits = await sql`
      select p.book, p.n, b.title,
        substring(p.body from greatest(1, strpos(lower(p.body), lower(${q})) - 45) for 220) as snippet
      from nr_pages p join nr_books b on b.id = p.book
      where b.owner = ${user.id} and b.state = 'ready'
        and (${book}::uuid is null or p.book = ${book}::uuid)
        and (to_tsvector('simple', p.body) @@ plainto_tsquery('simple', ${q}) or strpos(lower(p.body), lower(${q})) > 0)
      order by b.title, p.n limit 80`;
    return { hits };
  }

  return sql.begin(async tx => {
    const book = await owned(tx, user.id, body.id, true);

    if (op === "delete") {
      await tx`update nr_books set state = 'deleting', gc = true where id = ${book.id}`;
      return {};
    }

    if (op === "uploaded") {
      if (book.state !== "upload") bad("Upload was already finalised.", 409);
      const actual = await uploadedSize(book.id);
      if (actual !== Number(book.input_bytes)) bad("Stored file length differs from selected file.", 409);
      await tx`update nr_books set state = 'queued' where id = ${book.id}`;
      return {};
    }

    if (op === "member") {
      const shelf = asUUID(body.shelf, "Collection");
      const [s] = await tx`select id from nr_shelves where id = ${shelf} and owner = ${user.id}`;
      if (!s) bad("Collection not found.", 404);
      if (body.add === true) await tx`insert into nr_members(book, shelf) values(${book.id}, ${shelf}) on conflict do nothing`;
      else await tx`delete from nr_members where book = ${book.id} and shelf = ${shelf}`;
      return {};
    }

    if (book.state !== "ready") bad("This item is not ready to read.", 409);

    if (op === "open") {
      if (body.pending && body.pending.writer === book.writer) await savePosition(tx, book, body.pending);
      const writer = randomUUID();
      const [fresh] = await tx`update nr_books set opened = now(), writer = ${writer}, seq = 0 where id = ${book.id} returning *`;
      const pages = await tx`select n, w, h, art from nr_pages where book = ${book.id} order by n`;
      const marks = await tx`select id, pos, label from nr_marks where book = ${book.id} order by (pos->>'n')::int, created`;
      const mode = fresh.treatment === "comic" || fresh.fmt !== "pdf" ? "page" : "text";
      return { book: publicBook(fresh), pages, marks, writer, position: cleanPosition(fresh.pos, fresh.total) || initialPosition(mode) };
    }

    if (op === "save") return savePosition(tx, book, body);

    if (op === "finish") {
      await tx`update nr_books set finished = ${body.value === true} where id = ${book.id}`;
      return {};
    }

    if (op === "page") {
      const n = Number(body.n);
      if (!Number.isInteger(n) || n < 1 || n > book.total) bad("Page outside this book.");
      const [page] = await tx`
        select n, w, h, art, kind, body, blocks, panels, warning,
          exists(select 1 from nr_retry where book=${book.id} and n=${n}) as processing
        from nr_pages where book = ${book.id} and n = ${n}`;
      if (!page) bad("Page not available yet.", 409);
      return page;
    }

    if (op === "reanalyze") {
      const n = Number(body.n);
      if (!Number.isInteger(n) || n < 1 || n > book.total) bad("Page outside this book.");
      const lang = pick(body.lang || book.lang, languages, "OCR language");
      await rate(`reanalyze:${user.id}`, 45, 3600);
      await tx`
        insert into nr_retry(book, n, lang) values(${book.id}, ${n}, ${lang})
        on conflict(book, n) do update set lang = excluded.lang`;
      return {};
    }

    if (op === "mark") {
      if (body.remove) {
        await tx`delete from nr_marks where id = ${asUUID(body.remove, "Bookmark")} and book = ${book.id}`;
      } else {
        const pos = cleanPosition(body.pos, book.total);
        if (!pos) bad("Invalid bookmark position.");
        const label = trim(body.label || `Page ${pos.n}`, 100, "Bookmark label");
        await tx`
          insert into nr_marks(book, pos, label) values(${book.id}, ${tx.json(pos)}, ${label})
          on conflict(book, pos) do update set label = excluded.label`;
      }
      const marks = await tx`select id, pos, label from nr_marks where book = ${book.id} order by (pos->>'n')::int, created`;
      return { marks };
    }

    bad("Unknown action.", 404);
  });
}