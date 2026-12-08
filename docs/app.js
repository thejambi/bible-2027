(() => {
  "use strict";

  const P = window.PLAN_DATA;
  const KEY = "biay2027";
  const VERSIONS = [
    ["ESV", "English Standard Version"], ["NIV", "New International Version"], ["KJV", "King James Version"],
    ["NKJV", "New King James Version"], ["NASB", "New American Standard Bible"], ["CSB", "Christian Standard Bible"],
    ["NLT", "New Living Translation"], ["NRSVUE", "NRSV Updated Edition"], ["LSB", "Legacy Standard Bible"],
    ["AMP", "Amplified Bible"], ["MSG", "The Message"],
  ];
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  // ---------- storage ----------
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(`${KEY}:${k}`)) ?? d; } catch { return d; } };
  const save = (k, v) => localStorage.setItem(`${KEY}:${k}`, JSON.stringify(v));

  const settings = Object.assign({ plan: "balanced", version: "ESV" }, load("settings", {}));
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
  const link = (d) => `https://www.biblegateway.com/passage/?search=${encodeURIComponent(d.q)}&version=${encodeURIComponent(settings.version)}`;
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
        <a class="btn grow" href="${link(d)}" target="_blank" rel="noopener">Read in ${esc(settings.version)} ↗</a>
        <button class="btn grow ${on ? "done" : "primary"}" data-act="toggle" data-d="${s}" aria-pressed="${on}">${on ? "✓ Read" : "Mark as read"}</button>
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
      html += `<div class="callout"><strong>Starts Sunday, January 3, ${P.year}</strong>${n} day${n === 1 ? "" : "s"} to go. Browse ahead, pick a translation in Settings, and you're set.</div>`;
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
      <div class="what"><a href="${link(d)}" target="_blank" rel="noopener"><span class="dot"></span>${esc(d.r)}</a>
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
          <p class="muted small">Both plans read the same books in the same order on the same weekdays. <b>Balanced</b> evens out each day's length
          (no more 8,000-word Sundays) and eases off through November and December. Progress is kept separately for each plan.</p></div>
        <div class="field"><label for="ver">Translation for reading links</label>
          <select id="ver">${VERSIONS.map(([c, n]) => `<option value="${c}" ${c === settings.version ? "selected" : ""}>${c} · ${esc(n)}</option>`).join("")}</select>
          <span class="muted small">Links open the passage on BibleGateway.</span></div>
      </div>
      <div class="card"><h2>How the plan works</h2>
        <ul class="rows">${Object.entries(P.tracks).map(([k, m]) => `<li class="row t-${k}" style="grid-template-columns:150px 1fr"><div><span class="chip t-${k}">${esc(m.name)}</span></div><div>${esc(m.days)}<div class="meta">${esc(m.desc)}</div></div></li>`).join("")}</ul>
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
    $("ver").onchange = (e) => { settings.version = e.target.value; save("settings", settings); toast(`Reading links now use ${settings.version}`); };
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
    } else if (act === "export") exportBackup();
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

  render();
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
