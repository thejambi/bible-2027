(() => {
  "use strict";

  const P = window.PLAN_DATA;
  const KEY = "biay2027";
  const SIZES = [0.95, 1.05, 1.15, 1.28, 1.42]; // reader text size steps (rem)
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  // ---------- storage ----------
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(`${KEY}:${k}`)) ?? d; } catch { return d; } };
  const save = (k, v) => localStorage.setItem(`${KEY}:${k}`, JSON.stringify(v));

  const settings = Object.assign({ plan: "balanced", size: 2, footnotes: false }, load("settings", {}));
  delete settings.version; // BibleGateway links were replaced by the built-in BSB reader
  if (!P.plans[settings.plan]) settings.plan = "balanced";
  let done = load(`done:${settings.plan}`, {});

  // ---------- dates ----------
  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const todayOverride = new URLSearchParams(location.search).get("today"); // for previewing, e.g. ?today=2027-03-10
  const today = () => (todayOverride && /^\d{4}-\d{2}-\d{2}$/.test(todayOverride) ? todayOverride : iso(new Date()));
  const fmt = (s, opts) => parse(s).toLocaleDateString(undefined, opts);
  const longDate = (s) => fmt(s, { weekday: "long", month: "long", day: "numeric" });
  const YEAR_START = `${P.year}-01-01`, YEAR_END = `${P.year}-12-31`;
  const clampYear = (s) => (s < YEAR_START ? YEAR_START : s > YEAR_END ? YEAR_END : s);

  // ---------- plan helpers ----------
  let plan, byDate, totalWords, trackBooks;
  function usePlan() {
    plan = P.plans[settings.plan];
    byDate = new Map(plan.days.map((d) => [d.d, d]));
    totalWords = plan.days.reduce((a, d) => a + d.w, 0);
    trackBooks = {};
    for (const d of plan.days) {
      const list = (trackBooks[d.t] ||= []);
      for (const [b] of d.s) if (!list.includes(b)) list.push(b);
    }
  }
  usePlan();

  const mins = (w) => Math.max(1, Math.round(w / P.wpm));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const isDone = (s) => !!done[s];
  const lateDays = () => { const t = today(); return plan.days.filter((d) => d.d < t && !done[d.d]); };
  const weekOf = (s) => Math.floor((parse(s) - parse(P.start)) / 864e5 / 7) + 1;

  function stats() {
    const t = today();
    let words = 0, count = 0;
    for (const d of plan.days) if (done[d.d]) { words += d.w; count++; }
    // streak: consecutive scheduled days done, counting back from today (today may still be pending)
    let streak = 0;
    const past = plan.days.filter((d) => d.d <= t).reverse();
    for (let i = 0; i < past.length; i++) {
      if (done[past[i].d]) streak++;
      else if (i === 0 && past[i].d === t) continue;
      else break;
    }
    return { words, count, streak, pct: totalWords ? words / totalWords : 0, late: lateDays().length };
  }

  function bookProgress() {
    const read = P.books.map(() => 0);
    for (const d of plan.days) if (done[d.d]) for (const [b, , vs, ve] of d.s) read[b] += ve - vs + 1;
    return read.map((r, i) => r / P.books[i].verses.reduce((a, b) => a + b, 0));
  }

  // ---------- state & persistence ----------
  let sel = clampYear(today() < P.start ? P.start : today());
  let calMonth = today().startsWith(String(P.year)) ? parse(today()).getMonth() : 0;

  function setDone(s, val, quiet) {
    if (val) done[s] = Date.now(); else delete done[s];
    save(`done:${settings.plan}`, done);
    renderReaderFoot();
    if (!quiet) {
      const d = byDate.get(s);
      toast(val ? `Marked ${d.r} as read` : `Unmarked ${d.r}`, () => setDone(s, !val, true));
    }
    render();
  }

  let toastTimer;
  function toast(msg, undo) {
    const el = document.getElementById("toast");
    el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">Undo</button>' : ""}`;
    if (undo) el.querySelector("button").onclick = () => { el.classList.remove("show"); undo(); };
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 4000);
  }

  // ---------- rendering ----------
  const $ = (id) => document.getElementById(id);
  const trackChip = (t) => `<span class="chip t-${t}">${esc(P.tracks[t].name)}</span>`;

  function renderHeader() {
    const s = stats();
    $("planLabel").textContent = `${P.year} · ${plan.name} plan`;
    const c = 2 * Math.PI * 19;
    const fg = $("ringFg");
    fg.style.strokeDasharray = c;
    fg.style.strokeDashoffset = c * (1 - s.pct);
    $("ringPct").textContent = `${Math.floor(s.pct * 100)}%`;
  }

  function dayCard(s) {
    const d = byDate.get(s);
    const t = today();
    const nav = `
      <div class="daynav">
        <button class="iconbtn" data-act="go" data-d="${addDays(s, -1)}" ${s <= YEAR_START ? "disabled" : ""} aria-label="Previous day">‹</button>
        <div class="date">${esc(longDate(s))}<small>${s === t ? "Today" : t === clampYear(t) ? `<button class="todaylink" data-act="go" data-d="${t}">Back to today</button>` : P.year}${d ? ` · Week ${weekOf(s)} of 51` : ""}</small></div>
        <button class="iconbtn" data-act="go" data-d="${addDays(s, 1)}" ${s >= YEAR_END ? "disabled" : ""} aria-label="Next day">›</button>
      </div>`;
    if (!d) {
      const before = s < P.start;
      const next = plan.days.find((x) => x.d > s);
      return `<div class="card">${nav}
        <p class="reading" style="font-size:1.5rem">${before ? "Warm-up day" : "Catch-up day"}</p>
        <p class="meta">${before
          ? `No reading today. The plan begins <b>Sunday, January 3</b> with ${esc(P.plans[settings.plan].days[0].r)}.`
          : "The plan finished with Revelation 21–22 on Christmas Day. Use the rest of the year to catch up on anything you missed, or rest."}</p>
        ${next ? `<div class="actions"><button class="btn" data-act="go" data-d="${next.d}">Next reading: ${esc(next.r)} →</button></div>` : ""}
      </div>`;
    }
    const on = isDone(s);
    return `<div class="card hero t-${d.t}">${nav}
      ${trackChip(d.t)}
      <p class="reading">${esc(d.r)}</p>
      <p class="meta">≈ ${mins(d.w)} min · ${d.w.toLocaleString()} words${on ? ` · read ${esc(new Date(done[s]).toLocaleDateString(undefined, { month: "short", day: "numeric" }))}` : ""}</p>
      <div class="actions">
        <button class="btn grow ${on ? "" : "primary"}" data-act="read" data-d="${s}">${on ? "Read again" : "Start reading"}</button>
        <button class="btn grow ${on ? "done" : ""}" data-act="toggle" data-d="${s}" aria-pressed="${on}">${on ? "✓ Read" : "Mark as read"}</button>
      </div>
    </div>`;
  }

  function weekStrip(s) {
    const t = today();
    const d0 = parse(s); d0.setDate(d0.getDate() - d0.getDay());
    let cells = "";
    for (let i = 0; i < 7; i++) {
      const x = iso(d0); d0.setDate(d0.getDate() + 1);
      const d = byDate.get(x);
      const inYear = x >= YEAR_START && x <= YEAR_END;
      const cls = ["wd", d ? `t-${d.t}` : "free", d && done[x] ? "isdone" : "", x === s ? "sel" : "", x === t ? "today" : "", d && x < t && !done[x] ? "late" : ""].join(" ");
      cells += `<button class="${cls}" ${inYear ? `data-act="go" data-d="${x}"` : "disabled"} title="${d ? esc(d.r) : "No reading"}">
        <div class="dn">${WD[i]}</div><div class="dd">${parse(x).getDate()}</div>${d ? '<span class="mark"></span>' : ""}</button>`;
    }
    return `<div class="card"><h2>This week</h2><div class="week">${cells}</div>
      <div class="legend">${Object.keys(P.tracks).map((k) => `<span class="t-${k}"><i></i>${esc(P.tracks[k].name)} · ${esc(P.tracks[k].days)}</span>`).join("")}</div></div>`;
  }

  function renderToday() {
    const t = today();
    const s = stats();
    const late = lateDays();
    let html = "";
    if (t < P.start) {
      const n = Math.round((parse(P.start) - parse(t)) / 864e5);
      html += `<div class="callout"><strong>Starts Sunday, January 3, ${P.year}</strong>${n} day${n === 1 ? "" : "s"} to go. Browse ahead, or open the first reading to try the reader.</div>`;
    }
    if (late.length) {
      const show = late.slice(-4);
      html += `<div class="callout warn"><strong>${late.length} reading${late.length === 1 ? "" : "s"} to catch up on</strong>
        <ul class="rows">${show.map((d) => row(d, true)).join("")}</ul>
        <div class="actions">
          ${late.length > show.length ? `<a class="btn sm" href="#calendar" data-act="month" data-m="${parse(late[0].d).getMonth()}">See all</a>` : ""}
          <button class="btn sm" data-act="markall">Mark all ${late.length} as read</button>
        </div></div>`;
    }
    html += dayCard(sel);
    html += weekStrip(sel);
    html += `<div class="card"><h2>Progress</h2><div class="stats">
      <div class="stat"><b>${s.count}</b><span>of ${plan.days.length} days</span></div>
      <div class="stat"><b>${(s.pct * 100).toFixed(1)}%</b><span>of the Bible</span></div>
      <div class="stat"><b>${s.streak}</b><span>day streak</span></div>
      <div class="stat"><b>${s.late}</b><span>behind</span></div>
    </div></div>`;
    $("view-today").innerHTML = html;
  }

  function row(d, compact) {
    const t = today();
    const on = isDone(d.d);
    return `<li class="row t-${d.t} ${on ? "isdone" : ""} ${d.d === t ? "today" : ""}">
      <div class="when"><b>${compact ? esc(fmt(d.d, { month: "short", day: "numeric" })) : parse(d.d).getDate()}</b>${WD[parse(d.d).getDay()]}</div>
      <div class="what"><button class="ref" data-act="read" data-d="${d.d}" title="Open in the reader"><span class="dot"></span>${esc(d.r)}</button>
        <div class="meta">${esc(P.tracks[d.t].name)} · ≈ ${mins(d.w)} min</div></div>
      <button class="check" role="checkbox" aria-checked="${on}" aria-label="Mark ${esc(d.r)} as read" data-act="toggle" data-d="${d.d}"></button>
    </li>`;
  }

  function heatmap() {
    const t = today();
    const start = parse(YEAR_START); start.setDate(start.getDate() - start.getDay());
    const end = parse(YEAR_END);
    let cells = "", months = "", lastM = -1;
    for (let d = new Date(start); d <= end || d.getDay() !== 0; d.setDate(d.getDate() + 1)) {
      const x = iso(d);
      if (d.getDay() === 0) {
        const m = d.getMonth();
        const label = x >= YEAR_START && m !== lastM ? MONTHS[m] : "";
        if (label) lastM = m;
        months += `<span>${label}</span>`;
      }
      const day = byDate.get(x);
      if (x < YEAR_START || x > YEAR_END) { cells += `<span class="hc none"></span>`; continue; }
      if (!day) { cells += `<span class="hc free" title="${esc(fmt(x, { month: "short", day: "numeric" }))}: no reading"></span>`; continue; }
      const cls = ["hc", `t-${day.t}`, done[x] ? "isdone" : "", x < t && !done[x] ? "late" : "", x === t ? "today" : ""].join(" ");
      cells += `<button class="${cls}" data-act="go" data-d="${x}" title="${esc(fmt(x, { month: "short", day: "numeric" }))}: ${esc(day.r)}"></button>`;
    }
    return `<div class="card"><h2>${P.year} at a glance</h2>
      <div class="heat"><div class="heat-months">${months}</div><div class="heat-grid">${cells}</div></div>
      <div class="legend">${Object.keys(P.tracks).map((k) => `<span class="t-${k}"><i></i>${esc(P.tracks[k].name)}</span>`).join("")}
        <span class="muted">Faint = upcoming · solid = read · red outline = missed</span></div></div>`;
  }

  function renderCalendar() {
    const monthDays = (m) => plan.days.filter((d) => parse(d.d).getMonth() === m);
    const chips = MONTHS.map((n, i) => {
      const md = monthDays(i);
      const complete = md.length && md.every((d) => done[d.d]);
      return `<button data-act="month" data-m="${i}" aria-pressed="${i === calMonth}" class="${complete ? "complete" : ""}">${n}</button>`;
    }).join("");
    const days = monthDays(calMonth);
    let list = "", wk = null;
    for (const d of days) {
      const w = weekOf(d.d);
      if (w !== wk) { if (wk !== null) list += "</ul>"; list += `<div class="weekhead">Week ${w}</div><ul class="rows">`; wk = w; }
      list += row(d);
    }
    if (wk !== null) list += "</ul>";
    const n = days.filter((d) => done[d.d]).length;
    $("view-calendar").innerHTML = heatmap() + `<div class="card">
      <div class="months" role="group" aria-label="Month">${chips}</div>
      <div class="trackhead"><h2>${new Date(P.year, calMonth, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" })}</h2>
        <span class="muted small">${n} of ${days.length} read</span></div>
      ${list || '<p class="muted">No readings this month.</p>'}</div>`;
    const active = document.querySelector('.months [aria-pressed="true"]');
    if (active) active.parentElement.scrollLeft = active.offsetLeft - active.parentElement.clientWidth / 2;
  }

  function renderBooks() {
    const prog = bookProgress();
    let html = "";
    for (const [t, meta] of Object.entries(P.tracks)) {
      const books = trackBooks[t] || [];
      const tdays = plan.days.filter((d) => d.t === t);
      const tw = tdays.reduce((a, d) => a + d.w, 0);
      const rw = tdays.reduce((a, d) => a + (done[d.d] ? d.w : 0), 0);
      html += `<div class="card t-${t}"><div class="trackhead"><h2>${esc(meta.name)}</h2>
        <span class="muted small">${esc(meta.days)} · ${Math.floor((rw / tw) * 100)}%</span></div>
        ${books.map((b) => {
          const p = prog[b];
          return `<div class="book ${p >= 0.999 ? "full" : ""}"><span>${esc(P.books[b].name)}${p >= 0.999 ? " ✓" : ""}</span>
            <span class="bar"><i style="width:${(p * 100).toFixed(1)}%"></i></span><span class="pct">${Math.floor(p * 100)}%</span></div>`;
        }).join("")}</div>`;
    }
    $("view-books").innerHTML = html;
  }

  function renderSettings() {
    const planBtns = Object.entries(P.plans).map(([k, p]) => {
      const n = Object.keys(load(`done:${k}`, {})).length;
      return `<button data-act="plan" data-p="${k}" aria-pressed="${k === settings.plan}">${esc(p.name)}<small>${esc(p.desc)}${n ? ` · ${n} read` : ""}</small></button>`;
    }).join("");
    $("view-settings").innerHTML = `
      <div class="card"><h2>Plan</h2>
        <div class="field"><div class="seg">${planBtns}</div>
          <p class="muted small">Both plans read the same books in the same order on the same weekdays. <b>Balanced</b> follows Joel's original closely,
          usually within a reading of it, but smooths out the extremes: no more 40-minute Sundays or under-a-minute days. It eases off through November and December
          and still ends with Revelation 21–22 on Christmas Day. Progress is kept separately for each plan.</p></div>
      </div>
      <div class="card"><h2>Reader</h2>
        <div class="field"><label>Text size</label>
          <div class="seg">${SIZES.map((_, i) => `<button data-act="size" data-s="${i}" aria-pressed="${i === settings.size}" style="font-size:${0.8 + i * 0.12}rem" aria-label="Text size ${i + 1}">Aa</button>`).join("")}</div></div>
        <div class="field"><label>Translator footnotes</label>
          <div class="seg"><button data-act="fn" data-v="0" aria-pressed="${!settings.footnotes}">Hidden</button><button data-act="fn" data-v="1" aria-pressed="${!!settings.footnotes}">Shown</button></div></div>
        <p class="muted small">Scripture is the <a href="https://berean.bible" rel="noopener" target="_blank">Berean Standard Bible</a> (public domain), served by
          <a href="https://fetch.bible" rel="noopener" target="_blank">fetch.bible</a>. Each book is saved on this device the first time you open it, so passages you've opened also work offline.</p>
      </div>
      <div class="card"><h2>How the plan works</h2>
        <ul class="rows">${Object.entries(P.tracks).map(([k, m]) => `<li class="row t-${k}" style="grid-template-columns:150px 1fr"><div><span class="chip t-${k}">${esc(m.name)}</span></div><div>${esc(m.days)}<div class="meta">${esc(m.desc)}</div>${m.note ? `<div class="meta note">${esc(m.note)}</div>` : ""}</div></li>`).join("")}</ul>
        <p class="muted small">51 weeks, Sunday Jan 3 through Christmas Day. Jan 1–2 and Dec 26–31 are open for warm-up and catch-up.</p>
      </div>
      <div class="card"><h2>Your data</h2>
        <p class="muted small">Progress is saved in this browser only. Export a backup to move it to another device.</p>
        <div class="actions">
          <button class="btn" data-act="export">Export backup</button>
          <label class="btn" style="cursor:pointer">Import backup<input type="file" id="imp" accept="application/json,.json" hidden></label>
          <button class="btn danger" data-act="reset">Reset ${esc(plan.name)} progress</button>
        </div>
      </div>`;
    $("imp").onchange = importBackup;
  }

  function exportBackup() {
    const all = {};
    for (const k of Object.keys(P.plans)) all[k] = load(`done:${k}`, {});
    const blob = new Blob([JSON.stringify({ app: KEY, exported: new Date().toISOString(), settings, done: all }, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `bible-2027-progress-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function importBackup(e) {
    const f = e.target.files[0];
    if (!f) return;
    f.text().then((txt) => {
      const data = JSON.parse(txt);
      if (data.app !== KEY || typeof data.done !== "object") throw new Error("not a backup");
      let n = 0;
      for (const [k, v] of Object.entries(data.done)) {
        if (!P.plans[k]) continue;
        const merged = Object.assign(load(`done:${k}`, {}), v);
        n += Object.keys(v).length;
        save(`done:${k}`, merged);
      }
      done = load(`done:${settings.plan}`, {});
      toast(`Imported ${n} readings`);
      render();
    }).catch(() => toast("That file isn't a backup from this app"));
  }


  // ---------- Scripture: BSB via fetch.bible ----------
  // Each book is one static JSON file: contents[chapter][verse] = [openHtml, verseHtml, closeHtml].
  // A range v1..v2 is open(v1) + verseHtml(v1..v2) + close(v2). Books are kept with the Cache API,
  // so a book opened once also reads offline. (Same approach as the Gospel Harmony app.)
  const FB_URL = "https://v1.fetch.bible/bibles/eng_bsb/html/";
  const FB_IDS = ("gen exo lev num deu jos jdg rut 1sa 2sa 1ki 2ki 1ch 2ch ezr neh est job psa pro ecc sng isa jer lam ezk dan hos jol amo oba jon "
    + "mic nam hab zep hag zec mal mat mrk luk jhn act rom 1co 2co gal eph php col 1th 2th 1ti 2ti tit phm heb jas 1pe 2pe 1jn 2jn 3jn jud rev").split(" ");
  const FB_CACHE = "bsb-v1";
  const fbBooks = new Map();

  function fetchBook(b) {
    if (!fbBooks.has(b)) {
      const url = `${FB_URL}${FB_IDS[b]}.json`;
      const p = (async () => {
        let cache = null;
        try {
          cache = await caches.open(FB_CACHE);
          const hit = await cache.match(url);
          if (hit) return (await hit.json()).contents;
        } catch { cache = null; }
        const res = await fetch(url);
        if (!res.ok) throw new Error(`fetch.bible returned ${res.status}`);
        if (cache) cache.put(url, res.clone()).catch(() => {});
        return (await res.json()).contents;
      })();
      p.catch(() => fbBooks.delete(b));
      fbBooks.set(b, p);
    }
    return fbBooks.get(b);
  }
  const warm = (d) => d && [...new Set(d.s.map((x) => x[0]))].forEach((b) => fetchBook(b).catch(() => {}));

  // Only the handful of tags fetch.bible emits, and only the attributes we style.
  const SAFE_TAGS = new Set(["P", "H2", "H3", "H4", "H5", "SUP", "SPAN", "BR", "EM", "I", "B", "STRONG"]);
  const SAFE_ATTRS = new Set(["class", "data-v", "data-c"]);
  function sanitize(html) {
    const t = document.createElement("template");
    t.innerHTML = html;
    let dirty = true;
    while (dirty) {
      dirty = false;
      for (const el of t.content.querySelectorAll("*")) {
        if (!SAFE_TAGS.has(el.tagName)) { el.replaceWith(...el.childNodes); dirty = true; continue; }
        for (const a of [...el.attributes]) if (!SAFE_ATTRS.has(a.name)) el.removeAttribute(a.name);
      }
    }
    return t.innerHTML;
  }

  // day.s is a list of [book, chapter, vStart, vEnd]; merge into per-book runs.
  function dayRuns(day) {
    const runs = [];
    for (const [b, c, vs, ve] of day.s) {
      const last = runs[runs.length - 1];
      if (last && last.b === b) last.u.push([c, vs, ve]); else runs.push({ b, u: [[c, vs, ve]] });
    }
    return runs;
  }

  function runHtml(contents, run) {
    let html = "", last = null;
    for (const [c, vs, ve] of run.u) {
      const ch = contents[c];
      if (!ch) continue;
      if (vs > 1) { if (last) { html += last[2]; last = null; } html += `<h3 data-c="${c}">${c}:${vs}–${ve}</h3>`; }
      for (let v = vs; v <= Math.min(ve, ch.length - 1); v++) {
        const cell = ch[v];
        if (!cell || !cell[1]) continue; // verse omitted by the BSB (footnoted at the prior verse)
        if (!last) html += cell[0];
        html += cell[1];
        last = cell;
      }
    }
    if (last) html += last[2];
    return html.replace(/\(\s+/g, "(").replace(/\s+\)/g, ")");
  }

  // ---------- reader ----------
  const reader = { d: null, pushed: false };
  function applyReaderPrefs() {
    const dlg = $("reader");
    dlg.style.setProperty("--rsize", `${SIZES[settings.size] ?? SIZES[2]}rem`);
    dlg.classList.toggle("show-fn", !!settings.footnotes);
  }

  function openReader(s) {
    const d = byDate.get(s);
    if (!d) return;
    reader.d = s;
    const dlg = $("reader");
    const runs = dayRuns(d);
    const date = parse(s);
    dlg.innerHTML = `<div class="r-wrap t-${d.t}">
      <header class="r-head">
        <div class="r-title"><span class="r-k">${esc(P.tracks[d.t].name)} · ${esc(fmt(s, { weekday: "short", month: "short", day: "numeric" }))}</span><h2>${esc(d.r)}</h2></div>
        <div class="r-tools">
          <button class="iconbtn sm" data-r="smaller" aria-label="Smaller text" ${settings.size <= 0 ? "disabled" : ""}>A<small>−</small></button>
          <button class="iconbtn sm" data-r="bigger" aria-label="Larger text" ${settings.size >= SIZES.length - 1 ? "disabled" : ""}>A<small>+</small></button>
          <button class="btn sm r-fn" data-r="fn" aria-pressed="${!!settings.footnotes}" title="Show the BSB translators’ footnotes">Notes</button>
          <button class="iconbtn sm" data-r="close" aria-label="Close reader">✕</button>
        </div>
        <div class="r-progress"><i></i></div>
      </header>
      <div class="r-body"><article class="rtext">
        ${runs.map((r, i) => `<section class="r-bk ${P.books[r.b].name === "Psalms" ? "ps" : ""} ${P.books[r.b].verses.length === 1 ? "one" : ""}" data-i="${i}">
          ${runs.length > 1 || P.books[r.b].verses.length === 1 ? `<h2 class="r-bkname">${esc(P.books[r.b].name)}</h2>` : ""}
          <div class="r-txt"><p class="loading">Loading ${esc(P.books[r.b].name)}…</p></div></section>`).join("")}
        <p class="r-attr">Berean Standard Bible · public domain · via fetch.bible</p>
      </article></div>
      <footer class="r-foot"></footer>
    </div>`;
    applyReaderPrefs();
    renderReaderFoot();
    document.body.classList.add("reader-open");
    if (!dlg.open) dlg.showModal();
    if (!reader.pushed) { history.pushState({ reader: 1 }, ""); reader.pushed = true; }
    const body = dlg.querySelector(".r-body");
    body.scrollTop = 0;
    body.addEventListener("scroll", () => {
      const max = body.scrollHeight - body.clientHeight;
      dlg.querySelector(".r-progress i").style.width = `${max > 0 ? Math.min(100, (body.scrollTop / max) * 100) : 0}%`;
    }, { passive: true });
    runs.forEach((r, i) => loadRun(dlg.querySelector(`.r-bk[data-i="${i}"] .r-txt`), r, s));
    // have the next reading ready too
    const next = plan.days.find((x) => x.d > s);
    setTimeout(() => warm(next), 1500);
  }

  async function loadRun(box, run, s) {
    try {
      const contents = await fetchBook(run.b);
      if (reader.d !== s) return;
      box.innerHTML = sanitize(runHtml(contents, run)) || '<p class="muted">No text for this reference.</p>';
    } catch {
      if (reader.d !== s) return;
      box.innerHTML = `<div class="r-err"><p>Couldn’t load ${esc(P.books[run.b].name)} from fetch.bible.${navigator.onLine ? "" : " You appear to be offline; books you have opened before still work offline."}</p><button class="btn sm">Try again</button></div>`;
      box.querySelector("button").addEventListener("click", () => { box.innerHTML = '<p class="loading">Loading…</p>'; loadRun(box, run, s); });
    }
  }

  function renderReaderFoot() {
    const dlg = $("reader");
    const foot = dlg.querySelector(".r-foot");
    if (!foot || !reader.d) return;
    const s = reader.d, on = isDone(s);
    const idx = plan.days.findIndex((x) => x.d === s);
    const prev = plan.days[idx - 1], next = plan.days[idx + 1];
    const short = (x) => esc(fmt(x.d, { weekday: "short", month: "short", day: "numeric" }));
    foot.innerHTML = `
      <button class="iconbtn" data-r="go" data-d="${prev ? prev.d : ""}" ${prev ? "" : "disabled"} aria-label="Previous reading" title="${prev ? `${short(prev)}: ${esc(prev.r)}` : ""}">‹</button>
      ${on && next
        ? `<span class="r-done">✓ Read <button class="todaylink" data-r="toggle">undo</button></span><button class="btn primary grow" data-r="go" data-d="${next.d}">Next: ${esc(next.r)} →</button>`
        : `<button class="btn grow ${on ? "done" : "primary"}" data-r="toggle">${on ? "✓ Read" : "Mark as read"}</button>`}
      <button class="iconbtn" data-r="go" data-d="${next ? next.d : ""}" ${next ? "" : "disabled"} aria-label="Next reading" title="${next ? `${short(next)}: ${esc(next.r)}` : ""}">›</button>`;
  }

  function closeReader(fromHistory) {
    const dlg = $("reader");
    if (dlg.open) dlg.close();
    document.body.classList.remove("reader-open");
    reader.d = null;
    if (reader.pushed) { reader.pushed = false; if (!fromHistory) history.back(); }
  }

  function wireReader() {
    const dlg = $("reader");
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); closeReader(); });
    dlg.addEventListener("close", () => { if (reader.d) closeReader(); });
    window.addEventListener("popstate", () => { if (dlg.open) closeReader(true); });
    dlg.addEventListener("keydown", (e) => {
      if (e.target.closest("input, select, textarea")) return;
      const btn = e.key === "ArrowLeft" ? dlg.querySelector('.r-foot [aria-label="Previous reading"]') : e.key === "ArrowRight" ? dlg.querySelector('.r-foot [aria-label="Next reading"]') : null;
      if (btn && !btn.disabled) { e.preventDefault(); btn.click(); }
    });
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) return closeReader(); // backdrop
      const b = e.target.closest("[data-r]");
      if (!b) return;
      const r = b.dataset.r;
      if (r === "close") closeReader();
      else if (r === "smaller" || r === "bigger") {
        settings.size = Math.max(0, Math.min(SIZES.length - 1, settings.size + (r === "bigger" ? 1 : -1)));
        save("settings", settings); applyReaderPrefs();
        dlg.querySelector('[data-r="smaller"]').disabled = settings.size <= 0;
        dlg.querySelector('[data-r="bigger"]').disabled = settings.size >= SIZES.length - 1;
      } else if (r === "fn") {
        settings.footnotes = !settings.footnotes; save("settings", settings); applyReaderPrefs();
        b.setAttribute("aria-pressed", String(settings.footnotes));
      } else if (r === "toggle") setDone(reader.d, !isDone(reader.d), true);
      else if (r === "go" && b.dataset.d) { sel = b.dataset.d; openReader(b.dataset.d); render(); }
    });
  }

  // ---------- routing ----------
  const TABS = ["today", "calendar", "books", "settings"];
  function route() {
    const h = location.hash.slice(1);
    if (h.startsWith("day/")) { sel = clampYear(h.slice(4)); return "today"; }
    return TABS.includes(h) ? h : "today";
  }

  function render() {
    const tab = route();
    renderHeader();
    for (const t of TABS) {
      $(`view-${t}`).hidden = t !== tab;
      document.querySelector(`[data-tab="${t}"]`).setAttribute("aria-selected", t === tab);
    }
    ({ today: renderToday, calendar: renderCalendar, books: renderBooks, settings: renderSettings })[tab]();
  }

  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const act = el.dataset.act;
    if (act === "toggle") setDone(el.dataset.d, !isDone(el.dataset.d));
    else if (act === "go") {
      sel = el.dataset.d;
      if (route() !== "today" || location.hash.startsWith("#day/")) history.replaceState(null, "", "#today");
      render();
      if (el.classList.contains("hc")) window.scrollTo({ top: 0, behavior: "smooth" });
    } else if (act === "month") { e.preventDefault(); calMonth = +el.dataset.m; location.hash === "#calendar" ? render() : (location.hash = "calendar"); }
    else if (act === "markall") {
      const late = lateDays();
      if (!confirm(`Mark all ${late.length} missed readings as read?`)) return;
      const now = Date.now();
      late.forEach((d) => (done[d.d] = now));
      save(`done:${settings.plan}`, done);
      toast(`Marked ${late.length} readings as read`, () => { late.forEach((d) => delete done[d.d]); save(`done:${settings.plan}`, done); render(); });
      render();
    } else if (act === "plan") {
      settings.plan = el.dataset.p; save("settings", settings);
      done = load(`done:${settings.plan}`, {}); usePlan(); render();
      toast(`Switched to the ${plan.name} plan`);
    } else if (act === "read") openReader(el.dataset.d);
    else if (act === "size") { settings.size = +el.dataset.s; save("settings", settings); applyReaderPrefs(); render(); }
    else if (act === "fn") { settings.footnotes = el.dataset.v === "1"; save("settings", settings); applyReaderPrefs(); render(); }
    else if (act === "export") exportBackup();
    else if (act === "reset") {
      if (!confirm(`Clear all progress for the ${plan.name} plan? This can't be undone (export a backup first if unsure).`)) return;
      done = {}; save(`done:${settings.plan}`, done); render();
    }
  });

  window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  let lastDay = today();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && today() !== lastDay) {
      if (sel === clampYear(lastDay)) sel = clampYear(today());
      lastDay = today(); render();
    }
  });

  wireReader();
  render();
  warm(byDate.get(sel));
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
